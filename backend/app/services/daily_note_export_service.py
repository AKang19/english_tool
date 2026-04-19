"""Build PDF and CSV exports of daily-note items.

The router pre-fetches a list of items per part type (with note_date / note_title context)
and hands it to one of these renderers, which assemble the file output.
"""
from __future__ import annotations

import io
from collections import defaultdict
from urllib.parse import quote

from fastapi.responses import StreamingResponse
from fpdf import FPDF

from app.services.pdf_service import _create_pdf, _get_font_name, _render_table


PART_LABELS: dict[str, str] = {
    "correction": "Part 1 · 用法更正",
    "vocab": "Part 2 · 字彙整理",
    "phrase": "Part 3 · 常見語句",
    "memo": "Part 4 · 記下來的事項",
}

PART_ORDER = ["correction", "vocab", "phrase", "memo"]


def _streaming(content: bytes, filename: str, media_type: str) -> StreamingResponse:
    encoded = quote(filename)
    return StreamingResponse(
        io.BytesIO(content),
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )


# ---------- CSV ----------

CSV_HEADERS = [
    "date", "title", "type", "is_starred",
    # correction
    "original", "corrected", "explanation",
    # vocab
    "word", "chinese", "example", "kk_phonetic", "mnemonic_sentence", "mnemonic_story",
    # phrase
    "phrase", "phrase_chinese",
    # memo
    "memo_content",
]


def _row_for(item_type: str, it: dict) -> list[str]:
    base: dict[str, str] = {h: "" for h in CSV_HEADERS}
    base["date"] = it.get("note_date", "")
    base["title"] = it.get("note_title", "")
    base["type"] = item_type
    base["is_starred"] = "true" if it.get("is_starred") else "false"
    if item_type == "correction":
        base["original"] = it.get("original", "") or ""
        base["corrected"] = it.get("corrected", "") or ""
        base["explanation"] = it.get("explanation", "") or ""
    elif item_type == "vocab":
        base["word"] = it.get("word", "") or ""
        base["chinese"] = it.get("chinese", "") or ""
        base["example"] = it.get("example", "") or ""
        base["kk_phonetic"] = it.get("kk_phonetic", "") or ""
        base["mnemonic_sentence"] = it.get("mnemonic_sentence", "") or ""
        base["mnemonic_story"] = it.get("mnemonic_story", "") or ""
    elif item_type == "phrase":
        base["phrase"] = it.get("phrase", "") or ""
        base["phrase_chinese"] = it.get("chinese", "") or ""
    elif item_type == "memo":
        base["memo_content"] = it.get("content", "") or ""
    return [base[h] for h in CSV_HEADERS]


def build_csv(
    items_by_type: dict[str, list[dict]],
    parts: list[str],
    group_by: str,
    filename: str,
    title_line: str,
) -> tuple[StreamingResponse, bytes]:
    rows: list[list[str]] = []

    if group_by == "date":
        # Flatten everything, sort by date desc then by type order
        merged: list[tuple[str, dict]] = []
        for t in parts:
            for it in items_by_type.get(t, []):
                merged.append((t, it))
        merged.sort(key=lambda x: (x[1].get("note_date", ""), PART_ORDER.index(x[0])), reverse=True)
        for t, it in merged:
            rows.append(_row_for(t, it))
    else:  # group_by == "type"
        for t in parts:
            for it in items_by_type.get(t, []):
                rows.append(_row_for(t, it))

    lines = [f'"{title_line}"', ""]
    lines.append(",".join(f'"{h}"' for h in CSV_HEADERS))
    for row in rows:
        lines.append(",".join(f'"{(c or "").replace(chr(34), chr(34)+chr(34))}"' for c in row))
    csv_bytes = ("\ufeff" + "\n".join(lines)).encode("utf-8")
    return _streaming(csv_bytes, filename, "text/csv; charset=utf-8"), csv_bytes


# ---------- PDF ----------

def _section_heading(pdf: FPDF, text: str, size: int = 13) -> None:
    pdf.set_font(_get_font_name(), size=size)
    pdf.set_text_color(24, 144, 255)
    pdf.cell(0, 8, text, new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    pdf.ln(2)


def _render_part_table(pdf: FPDF, item_type: str, items: list[dict], include_date: bool) -> None:
    if not items:
        pdf.set_font(_get_font_name(), size=10)
        pdf.set_text_color(150, 150, 150)
        pdf.cell(0, 6, "（無項目）", new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0, 0, 0)
        return

    if item_type == "correction":
        keys = ["original", "corrected", "explanation"]
        labels = ["原句", "更正", "說明"]
    elif item_type == "vocab":
        keys = ["word", "chinese", "kk_phonetic", "example", "mnemonic_sentence"]
        labels = ["字彙", "中文", "KK", "例句", "諧音"]
    elif item_type == "phrase":
        keys = ["phrase", "chinese"]
        labels = ["英文", "中文"]
    else:  # memo
        keys = ["content"]
        labels = ["內容"]

    if include_date:
        keys = ["note_date"] + keys
        labels = ["日期"] + labels

    rows = [{k: (it.get(k) or "") for k in keys} for it in items]
    _render_table(pdf, labels, keys, rows)


def build_pdf(
    items_by_type: dict[str, list[dict]],
    parts: list[str],
    group_by: str,
    filename: str,
    title_line: str,
) -> tuple[StreamingResponse, bytes]:
    pdf = _create_pdf()
    pdf.add_page()

    pdf.set_font(_get_font_name(), size=16)
    pdf.cell(0, 10, title_line, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    if group_by == "type":
        for t in parts:
            items = items_by_type.get(t, [])
            _section_heading(pdf, f"{PART_LABELS[t]}（{len(items)}）")
            _render_part_table(pdf, t, items, include_date=True)
            pdf.ln(6)
    else:  # group_by == "date"
        # Build {date: {type: [items]}}
        by_date: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
        title_by_date: dict[str, str] = {}
        for t in parts:
            for it in items_by_type.get(t, []):
                d = it.get("note_date", "")
                by_date[d][t].append(it)
                if d not in title_by_date:
                    title_by_date[d] = it.get("note_title", "")
        for d in sorted(by_date.keys(), reverse=True):
            _section_heading(pdf, f"{d} · {title_by_date.get(d, '')}", size=14)
            for t in parts:
                if not by_date[d].get(t):
                    continue
                pdf.set_font(_get_font_name(), size=11)
                pdf.set_text_color(80, 80, 80)
                pdf.cell(0, 6, PART_LABELS[t], new_x="LMARGIN", new_y="NEXT")
                pdf.set_text_color(0, 0, 0)
                _render_part_table(pdf, t, by_date[d][t], include_date=False)
                pdf.ln(3)
            pdf.ln(4)

    pdf_bytes = pdf.output()
    return _streaming(pdf_bytes, filename, "application/pdf"), pdf_bytes
