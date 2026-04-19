"""CSV export service."""

from fastapi.responses import StreamingResponse

from app.services.pdf_service import download_response


def build_csv_response(
    headers: list[str],
    rows: list[list[str]],
    filename: str,
    title_line: str | None = None,
) -> tuple[StreamingResponse, bytes]:
    """Build a CSV StreamingResponse with BOM for Excel compatibility.

    Returns (response, csv_bytes).
    """
    lines: list[str] = []
    if title_line:
        lines.append(f'"{title_line}"')
        lines.append("")
    lines.append(",".join(f'"{h}"' for h in headers))
    for row in rows:
        lines.append(",".join(f'"{c.replace(chr(34), chr(34)+chr(34))}"' for c in row))

    csv_bytes = ("\ufeff" + "\n".join(lines)).encode("utf-8")
    return download_response(csv_bytes, filename, "text/csv; charset=utf-8"), csv_bytes
