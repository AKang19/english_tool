"""Daily notes: upload TSV, list, view, and add vocab to wordbook."""
import re
import uuid

from fastapi import APIRouter, Depends, Form, HTTPException, Query, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    CollectionItem,
    DailyCorrection,
    DailyMemo,
    DailyNote,
    DailyPhrase,
    DailyVocab,
    User,
    Word,
    WordGroup,
)
from app.schemas import (
    AddVocabToWordbookRequest,
    CorrectionWithContext,
    DailyNoteOut,
    DailyNoteSummary,
    MemoWithContext,
    PhraseWithContext,
    StarToggleRequest,
    VocabWithContext,
)
from app.services.daily_note_export_service import build_csv as export_build_csv, build_pdf as export_build_pdf
from app.services.daily_note_service import normalize_tsv
from app.services.file_store import save_file

router = APIRouter(prefix="/api/daily-notes", tags=["daily-notes"])

FN_DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})[_-]*(.*?)(?:\s*\(\d+\))?\.tsv$")


def _parse_filename(filename: str) -> tuple[str | None, str]:
    """Return (date or None, title)."""
    m = FN_DATE_RE.search(filename)
    if not m:
        return None, filename.rsplit(".", 1)[0]
    date = m.group(1)
    title = (m.group(2) or "").strip()
    if not title:
        title = "每日筆記"
    return date, title


@router.post("/upload", response_model=DailyNoteOut)
async def upload_daily_note(
    file: UploadFile,
    note_date: str | None = Form(None),
    title: str | None = Form(None),
    overwrite: bool = Form(False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith(".tsv"):
        raise HTTPException(status_code=400, detail="請上傳 .tsv 檔案")

    content = await file.read()
    for encoding in ("utf-8-sig", "utf-8", "big5", "gbk"):
        try:
            raw_text = content.decode(encoding)
            break
        except (UnicodeDecodeError, LookupError):
            continue
    else:
        raise HTTPException(status_code=400, detail="無法解析檔案編碼")

    fn_date, fn_title = _parse_filename(file.filename)
    final_date = note_date or fn_date
    if not final_date or not re.match(r"^\d{4}-\d{2}-\d{2}$", final_date):
        raise HTTPException(status_code=400, detail="無法從檔名取得日期（YYYY-MM-DD），請手動指定")
    final_title = title or fn_title

    existing = await db.execute(
        select(DailyNote).where(DailyNote.user_id == user.id, DailyNote.note_date == final_date)
    )
    existing_note = existing.scalar_one_or_none()
    if existing_note and not overwrite:
        raise HTTPException(
            status_code=409,
            detail={"message": f"該日期 {final_date} 已有筆記", "existing_id": str(existing_note.id)},
        )

    try:
        normalized = await normalize_tsv(raw_text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"LLM 正規化失敗：{e}")

    if existing_note:
        # Load children to clean up polymorphic collection refs
        loaded = await db.execute(
            select(DailyNote)
            .options(
                selectinload(DailyNote.corrections),
                selectinload(DailyNote.vocabs),
                selectinload(DailyNote.phrases),
                selectinload(DailyNote.memos),
            )
            .where(DailyNote.id == existing_note.id)
        )
        existing_full = loaded.scalar_one()
        pairs = (
            [("correction", c.id) for c in existing_full.corrections]
            + [("vocab", v.id) for v in existing_full.vocabs]
            + [("phrase", p.id) for p in existing_full.phrases]
            + [("memo", m.id) for m in existing_full.memos]
        )
        if pairs:
            from sqlalchemy import delete, tuple_
            await db.execute(
                delete(CollectionItem).where(
                    tuple_(CollectionItem.item_type, CollectionItem.item_id).in_(pairs)
                )
            )
        await db.delete(existing_full)
        await db.flush()

    note = DailyNote(
        user_id=user.id,
        note_date=final_date,
        title=final_title,
        filename=file.filename,
        raw_content=raw_text,
    )
    db.add(note)
    await db.flush()

    for i, c in enumerate(normalized["corrections"]):
        db.add(DailyCorrection(note_id=note.id, sort_order=i, **c))
    for i, v in enumerate(normalized["vocabs"]):
        db.add(DailyVocab(note_id=note.id, sort_order=i, **v))
    for i, p in enumerate(normalized["phrases"]):
        db.add(DailyPhrase(note_id=note.id, sort_order=i, **p))
    for i, m in enumerate(normalized["memos"]):
        db.add(DailyMemo(note_id=note.id, sort_order=i, **m))

    await db.commit()

    result = await db.execute(
        select(DailyNote)
        .options(
            selectinload(DailyNote.corrections),
            selectinload(DailyNote.vocabs),
            selectinload(DailyNote.phrases),
            selectinload(DailyNote.memos),
        )
        .where(DailyNote.id == note.id)
    )
    return result.scalar_one()


@router.get("", response_model=list[DailyNoteSummary])
async def list_daily_notes(
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    corr_count = select(DailyCorrection.note_id, func.count().label("n")).group_by(DailyCorrection.note_id).subquery()
    vocab_count = select(DailyVocab.note_id, func.count().label("n")).group_by(DailyVocab.note_id).subquery()
    phrase_count = select(DailyPhrase.note_id, func.count().label("n")).group_by(DailyPhrase.note_id).subquery()
    memo_count = select(DailyMemo.note_id, func.count().label("n")).group_by(DailyMemo.note_id).subquery()

    stmt = (
        select(
            DailyNote.id,
            DailyNote.note_date,
            DailyNote.title,
            DailyNote.filename,
            DailyNote.created_at,
            func.coalesce(corr_count.c.n, 0).label("correction_count"),
            func.coalesce(vocab_count.c.n, 0).label("vocab_count"),
            func.coalesce(phrase_count.c.n, 0).label("phrase_count"),
            func.coalesce(memo_count.c.n, 0).label("memo_count"),
        )
        .outerjoin(corr_count, corr_count.c.note_id == DailyNote.id)
        .outerjoin(vocab_count, vocab_count.c.note_id == DailyNote.id)
        .outerjoin(phrase_count, phrase_count.c.note_id == DailyNote.id)
        .outerjoin(memo_count, memo_count.c.note_id == DailyNote.id)
        .where(DailyNote.user_id == user.id)
        .order_by(DailyNote.note_date.desc())
    )
    if date_from:
        stmt = stmt.where(DailyNote.note_date >= date_from)
    if date_to:
        stmt = stmt.where(DailyNote.note_date <= date_to)

    result = await db.execute(stmt)
    return [DailyNoteSummary(**r._mapping) for r in result.all()]


@router.get("/export")
async def export_daily_notes(
    format: str = Query(..., pattern="^(csv|pdf)$"),
    parts: str = Query("correction,vocab,phrase,memo"),
    range_type: str = Query("all", pattern="^(all|date_range|collection|starred|single_date)$"),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    collection_id: uuid.UUID | None = Query(None),
    group_by: str = Query("date", pattern="^(date|type)$"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    parts_list = [p.strip() for p in parts.split(",") if p.strip() in ITEM_MODELS]
    if not parts_list:
        raise HTTPException(status_code=400, detail="parts 至少要有一項")

    member_ids_by_type: dict[str, set[uuid.UUID]] | None = None
    if range_type == "collection":
        if not collection_id:
            raise HTTPException(status_code=400, detail="collection_id 必填")
        from app.models import Collection
        owns = await db.execute(
            select(Collection.id).where(Collection.id == collection_id, Collection.user_id == user.id)
        )
        if not owns.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="找不到收藏夾")
        cm_r = await db.execute(
            select(CollectionItem.item_type, CollectionItem.item_id)
            .where(CollectionItem.collection_id == collection_id)
        )
        member_ids_by_type = {}
        for it_type, it_id in cm_r.all():
            member_ids_by_type.setdefault(it_type, set()).add(it_id)

    items_by_type: dict[str, list[dict]] = {}
    for t in parts_list:
        model, _ = ITEM_MODELS[t]
        stmt = (
            select(model, DailyNote.id, DailyNote.note_date, DailyNote.title)
            .join(DailyNote, model.note_id == DailyNote.id)
            .where(DailyNote.user_id == user.id)
            .order_by(DailyNote.note_date.desc(), model.sort_order.asc())
        )
        if range_type == "starred":
            stmt = stmt.where(model.is_starred.is_(True))
        elif range_type == "single_date":
            if not date_from:
                raise HTTPException(status_code=400, detail="single_date 需要 date_from")
            stmt = stmt.where(DailyNote.note_date == date_from)
        elif range_type == "date_range":
            if date_from:
                stmt = stmt.where(DailyNote.note_date >= date_from)
            if date_to:
                stmt = stmt.where(DailyNote.note_date <= date_to)
        elif range_type == "collection":
            ids = (member_ids_by_type or {}).get(t, set())
            if not ids:
                items_by_type[t] = []
                continue
            stmt = stmt.where(model.id.in_(ids))

        result = await db.execute(stmt)
        items: list[dict] = []
        for item, _note_id, note_date, note_title in result.all():
            d = {c.name: getattr(item, c.name) for c in item.__table__.columns}
            d["note_date"] = note_date
            d["note_title"] = note_title
            items.append(d)
        items_by_type[t] = items

    range_desc = {
        "all": "全部",
        "starred": "星標",
        "collection": "收藏夾",
        "date_range": f"{date_from or ''} ~ {date_to or ''}",
        "single_date": date_from or "",
    }[range_type]
    title_line = f"每日筆記匯出 · {range_desc}"
    base = f"daily_notes_{range_type}"
    if range_type == "single_date" and date_from:
        base = f"daily_notes_{date_from}"
    elif range_type == "date_range":
        base = f"daily_notes_{date_from or 'start'}_{date_to or 'end'}"

    if format == "csv":
        filename = f"{base}.csv"
        response, csv_bytes = export_build_csv(items_by_type, parts_list, group_by, filename, title_line)
        await save_file(db, user.id, filename, "csv", csv_bytes)
        return response
    else:
        filename = f"{base}.pdf"
        response, pdf_bytes = export_build_pdf(items_by_type, parts_list, group_by, filename, title_line)
        await save_file(db, user.id, filename, "pdf", pdf_bytes)
        return response


@router.get("/{note_id}", response_model=DailyNoteOut)
async def get_daily_note(
    note_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DailyNote)
        .options(
            selectinload(DailyNote.corrections),
            selectinload(DailyNote.vocabs),
            selectinload(DailyNote.phrases),
            selectinload(DailyNote.memos),
        )
        .where(DailyNote.id == note_id, DailyNote.user_id == user.id)
    )
    note = result.scalar_one_or_none()
    if not note:
        raise HTTPException(status_code=404, detail="找不到筆記")
    return note


@router.delete("/{note_id}")
async def delete_daily_note(
    note_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DailyNote)
        .options(
            selectinload(DailyNote.corrections),
            selectinload(DailyNote.vocabs),
            selectinload(DailyNote.phrases),
            selectinload(DailyNote.memos),
        )
        .where(DailyNote.id == note_id, DailyNote.user_id == user.id)
    )
    note = result.scalar_one_or_none()
    if not note:
        raise HTTPException(status_code=404, detail="找不到筆記")

    # Clean up collection_items that reference this note's children (polymorphic FK)
    pairs = (
        [("correction", c.id) for c in note.corrections]
        + [("vocab", v.id) for v in note.vocabs]
        + [("phrase", p.id) for p in note.phrases]
        + [("memo", m.id) for m in note.memos]
    )
    if pairs:
        from sqlalchemy import delete, tuple_
        await db.execute(
            delete(CollectionItem).where(
                tuple_(CollectionItem.item_type, CollectionItem.item_id).in_(pairs)
            )
        )

    await db.delete(note)
    await db.commit()
    return {"ok": True}


# --- Cross-day item listing ---

ITEM_MODELS = {
    "correction": (DailyCorrection, CorrectionWithContext),
    "vocab": (DailyVocab, VocabWithContext),
    "phrase": (DailyPhrase, PhraseWithContext),
    "memo": (DailyMemo, MemoWithContext),
}


SEARCH_COLUMNS = {
    "correction": ("original", "corrected", "explanation"),
    "vocab": ("word", "chinese", "example", "kk_phonetic", "mnemonic_sentence", "mnemonic_story"),
    "phrase": ("phrase", "chinese"),
    "memo": ("content",),
}


@router.get("/items/{item_type}")
async def list_items_by_type(
    item_type: str,
    starred_only: bool = Query(False),
    q: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase / memo")
    model, schema = ITEM_MODELS[item_type]

    stmt = (
        select(model, DailyNote.id, DailyNote.note_date, DailyNote.title)
        .join(DailyNote, model.note_id == DailyNote.id)
        .where(DailyNote.user_id == user.id)
        .order_by(DailyNote.note_date.desc(), model.sort_order.asc())
    )
    if starred_only:
        stmt = stmt.where(model.is_starred.is_(True))
    if date_from:
        stmt = stmt.where(DailyNote.note_date >= date_from)
    if date_to:
        stmt = stmt.where(DailyNote.note_date <= date_to)
    if q:
        like = f"%{q}%"
        cols = [getattr(model, c).ilike(like) for c in SEARCH_COLUMNS[item_type]]
        stmt = stmt.where(or_(*cols))

    result = await db.execute(stmt)
    out = []
    for item, note_id, note_date, note_title in result.all():
        data = {c.name: getattr(item, c.name) for c in item.__table__.columns}
        data["note_id"] = note_id
        data["note_date"] = note_date
        data["note_title"] = note_title
        out.append(schema(**data))
    return out


@router.patch("/items/{item_type}/{item_id}/star")
async def toggle_star(
    item_type: str,
    item_id: uuid.UUID,
    payload: StarToggleRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase / memo")
    model, _ = ITEM_MODELS[item_type]
    result = await db.execute(
        select(model).join(DailyNote).where(model.id == item_id, DailyNote.user_id == user.id)
    )
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="找不到項目")
    item.is_starred = payload.is_starred
    await db.commit()
    return {"ok": True, "is_starred": item.is_starred}


@router.post("/vocabs/{vocab_id}/add-to-wordbook")
async def add_vocab_to_wordbook(
    vocab_id: uuid.UUID,
    payload: AddVocabToWordbookRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DailyVocab).join(DailyNote)
        .where(DailyVocab.id == vocab_id, DailyNote.user_id == user.id)
    )
    vocab = result.scalar_one_or_none()
    if not vocab:
        raise HTTPException(status_code=404, detail="找不到單字")

    if payload.word_group_id:
        r = await db.execute(
            select(WordGroup).where(WordGroup.id == payload.word_group_id, WordGroup.user_id == user.id)
        )
        group = r.scalar_one_or_none()
        if not group:
            raise HTTPException(status_code=404, detail="找不到單字群組")
    else:
        if not payload.new_group_title or not payload.new_group_saved_date:
            raise HTTPException(status_code=400, detail="需指定已有群組或提供新群組標題與日期")
        group = WordGroup(
            title=payload.new_group_title,
            saved_date=payload.new_group_saved_date,
            user_id=user.id,
        )
        db.add(group)
        await db.flush()

    # Combine mnemonic_sentence + mnemonic_story into one mnemonic text
    mnemonic_parts = [p for p in (vocab.mnemonic_sentence, vocab.mnemonic_story) if p]
    mnemonic = "\n".join(mnemonic_parts) if mnemonic_parts else None

    count_r = await db.execute(
        select(func.count()).select_from(Word).where(Word.group_id == group.id)
    )
    sort_order = count_r.scalar() or 0

    db.add(Word(
        group_id=group.id,
        english=vocab.word,
        chinese=vocab.chinese,
        kk_phonetic=vocab.kk_phonetic,
        mnemonic=mnemonic,
        example_sentence=vocab.example,
        sort_order=sort_order,
    ))
    vocab.added_to_wordbook = True
    await db.commit()
    return {"ok": True, "group_id": str(group.id)}
