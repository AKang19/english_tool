"""Normalize user-supplied daily-note TSV files into a canonical JSON structure via LLM.

The TSV format has evolved organically over time — header names, column counts, and Part
labels vary between files. Rather than hand-rolling a fragile heuristic parser, we hand
the raw text to an LLM and ask it to return a fixed JSON shape.
"""
import json
import os

from openai import AsyncOpenAI

client = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY"))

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
