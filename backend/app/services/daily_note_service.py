"""Normalize user-supplied daily-note TSV files into a canonical JSON structure via LLM.

The TSV format has evolved organically over time — header names, column counts, and Part
labels vary between files. Rather than hand-rolling a fragile heuristic parser, we hand
the raw text to an LLM and ask it to return a fixed JSON shape.
"""
import json
import os
import re

from openai import AsyncOpenAI

client = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY"))


_FN_DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})[_-]*(.*?)(?:\s*\(\d+\))?\.tsv$")


def parse_tsv_filename(filename: str) -> tuple[str | None, str]:
    """Extract (YYYY-MM-DD date, title) from a daily-note tsv filename.

    Returns (None, stem) if the filename does not start with a recognizable date.
    """
    m = _FN_DATE_RE.search(filename)
    if not m:
        return None, filename.rsplit(".", 1)[0]
    date = m.group(1)
    title = (m.group(2) or "").strip() or "每日筆記"
    return date, title


def decode_upload(content: bytes) -> str:
    """Decode a user-uploaded bytes blob by trying common Chinese encodings."""
    for encoding in ("utf-8-sig", "utf-8", "big5", "gbk"):
        try:
            return content.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    raise ValueError("無法解析檔案編碼")


import uuid  # noqa: E402

from sqlalchemy import select  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession  # noqa: E402

from app.models import (  # noqa: E402
    Collection,
    CollectionItem,
    DailyCorrection,
    DailyMemo,
    DailyNote,
    DailyPhrase,
    DailyVocab,
)


PART_MODELS = {
    "correction": DailyCorrection,
    "vocab": DailyVocab,
    "phrase": DailyPhrase,
    "memo": DailyMemo,
}


async def fetch_export_items(
    db: AsyncSession,
    user_id: uuid.UUID,
    parts: list[str],
    range_type: str,
    date_from: str | None,
    date_to: str | None,
    collection_id: uuid.UUID | None,
) -> dict[str, list[dict]]:
    """Return {part_type: [item_dict, ...]} for the given filters.

    Each item_dict contains all columns of the underlying ORM row plus
    note_date / note_title for rendering context. Raises ValueError on bad
    input; caller translates to HTTP errors.
    """
    member_ids_by_type: dict[str, set[uuid.UUID]] | None = None
    if range_type == "collection":
        if not collection_id:
            raise ValueError("collection_id 必填")
        owns = await db.execute(
            select(Collection.id).where(Collection.id == collection_id, Collection.user_id == user_id)
        )
        if not owns.scalar_one_or_none():
            raise LookupError("找不到收藏夾")
        cm_r = await db.execute(
            select(CollectionItem.item_type, CollectionItem.item_id)
            .where(CollectionItem.collection_id == collection_id)
        )
        member_ids_by_type = {}
        for it_type, it_id in cm_r.all():
            member_ids_by_type.setdefault(it_type, set()).add(it_id)

    out: dict[str, list[dict]] = {}
    for t in parts:
        model = PART_MODELS[t]
        stmt = (
            select(model, DailyNote.note_date, DailyNote.title)
            .join(DailyNote, model.note_id == DailyNote.id)
            .where(DailyNote.user_id == user_id)
            .order_by(DailyNote.note_date.desc(), model.sort_order.asc())
        )
        if range_type == "starred":
            stmt = stmt.where(model.is_starred.is_(True))
        elif range_type == "single_date":
            if not date_from:
                raise ValueError("single_date 需要 date_from")
            stmt = stmt.where(DailyNote.note_date == date_from)
        elif range_type == "date_range":
            if date_from:
                stmt = stmt.where(DailyNote.note_date >= date_from)
            if date_to:
                stmt = stmt.where(DailyNote.note_date <= date_to)
        elif range_type == "collection":
            ids = (member_ids_by_type or {}).get(t, set())
            if not ids:
                out[t] = []
                continue
            stmt = stmt.where(model.id.in_(ids))

        result = await db.execute(stmt)
        items: list[dict] = []
        for item, note_date, note_title in result.all():
            d = {c.name: getattr(item, c.name) for c in item.__table__.columns}
            d["note_date"] = note_date
            d["note_title"] = note_title
            items.append(d)
        out[t] = items
    return out


def build_export_title_and_base(
    range_type: str,
    date_from: str | None,
    date_to: str | None,
) -> tuple[str, str]:
    """Return (title_line, filename_base) for a given export range."""
    range_desc = {
        "all": "全部",
        "starred": "星標",
        "collection": "收藏夾",
        "date_range": f"{date_from or ''} ~ {date_to or ''}",
        "single_date": date_from or "",
    }[range_type]
    title_line = f"每日筆記匯出 · {range_desc}"
    if range_type == "single_date" and date_from:
        base = f"daily_notes_{date_from}"
    elif range_type == "date_range":
        base = f"daily_notes_{date_from or 'start'}_{date_to or 'end'}"
    else:
        base = f"daily_notes_{range_type}"
    return title_line, base

SYSTEM_PROMPT = """You normalize handwritten English-study TSV files into a strict JSON structure.

Each file has 4 parts. Column headers, part labels, and layouts vary between files — you must extract
the semantic content regardless of the on-disk schema. Ignore BOM, header rows, section-divider rows,
# index columns, and purely empty rows.

Return JSON exactly matching this shape:

{
  "corrections": [{"original": str, "corrected": str, "explanation": str | null}],
  "vocabs": [{"word": str, "chinese": str | null, "example": str | null, "kk_phonetic": str | null, "mnemonic_sentence": str | null, "mnemonic_story": str | null}],
  "phrases": [{"phrase": str, "chinese": str | null}],
  "memos": [{"content": str}]
}

Rules:
- Part 1 = corrections: pairs of original (wrong) sentence and corrected sentence, plus optional Chinese explanation.
- Part 2 = vocabulary: English word/phrase + Chinese meaning. If extra fields exist (example sentence, KK phonetic, 諧音句子, 諧音故事), extract each into its own key.
  - When multiple sub-fields are packed into a single cell separated by "/" with labels like "Example (EN):", "KK:", "諧音句子：", "諧音故事：", split them into the right keys.
  - KK phonetic: keep the bracket form like [ˌɛnˈdʒɪnɪrɪŋ], strip any trailing Chinese pronunciation hint in parentheses.
- Part 3 = common phrases: English sentence/expression + Chinese translation.
- Part 4 = memos: single piece of text per row (a point the user wants remembered).
- Preserve the original order of items within each part.
- If a field is missing or empty, use null (not empty string).
- Never invent content. Only use what is present in the input.
- Return {} keys even if a part is empty (use empty arrays).

Return ONLY the JSON object. No prose, no code fences."""


async def normalize_tsv(raw_text: str) -> dict:
    response = await client.chat.completions.create(
        model="gpt-5.4",
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": raw_text},
        ],
        temperature=0,
        response_format={"type": "json_object"},
    )
    content = response.choices[0].message.content
    data = json.loads(content)

    return {
        "corrections": [
            {
                "original": (c.get("original") or "").strip(),
                "corrected": (c.get("corrected") or "").strip(),
                "explanation": _clean(c.get("explanation")),
            }
            for c in data.get("corrections", [])
            if (c.get("original") or "").strip() and (c.get("corrected") or "").strip()
        ],
        "vocabs": [
            {
                "word": (v.get("word") or "").strip(),
                "chinese": _clean(v.get("chinese")),
                "example": _clean(v.get("example")),
                "kk_phonetic": _clean(v.get("kk_phonetic")),
                "mnemonic_sentence": _clean(v.get("mnemonic_sentence")),
                "mnemonic_story": _clean(v.get("mnemonic_story")),
            }
            for v in data.get("vocabs", [])
            if (v.get("word") or "").strip()
        ],
        "phrases": [
            {
                "phrase": (p.get("phrase") or "").strip(),
                "chinese": _clean(p.get("chinese")),
            }
            for p in data.get("phrases", [])
            if (p.get("phrase") or "").strip()
        ],
        "memos": [
            {"content": (m.get("content") or "").strip()}
            for m in data.get("memos", [])
            if (m.get("content") or "").strip()
        ],
    }


def _clean(val) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s or None
