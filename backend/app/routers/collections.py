"""Collections: user-defined groupings of daily-note items (any type)."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    Collection,
    CollectionItem,
    DailyCorrection,
    DailyMemo,
    DailyNote,
    DailyPhrase,
    DailyVocab,
    User,
)
from app.schemas import (
    AddItemRequest,
    CollectionCreate,
    CollectionSummary,
    CollectionUpdate,
)
from app.schemas.daily_note import (
    CorrectionWithContext,
    MemoWithContext,
    PhraseWithContext,
    VocabWithContext,
)

router = APIRouter(prefix="/api/collections", tags=["collections"])

ITEM_MODELS = {
    "correction": (DailyCorrection, CorrectionWithContext),
    "vocab": (DailyVocab, VocabWithContext),
    "phrase": (DailyPhrase, PhraseWithContext),
    "memo": (DailyMemo, MemoWithContext),
}


async def _get_owned_collection(db: AsyncSession, user: User, collection_id: uuid.UUID) -> Collection:
    r = await db.execute(
        select(Collection).where(Collection.id == collection_id, Collection.user_id == user.id)
    )
    c = r.scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="找不到收藏夾")
    return c


@router.get("", response_model=list[CollectionSummary])
async def list_collections(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item_count_sub = (
        select(CollectionItem.collection_id, func.count().label("n"))
        .group_by(CollectionItem.collection_id)
        .subquery()
    )
    stmt = (
        select(
            Collection.id,
            Collection.name,
            Collection.color,
            Collection.created_at,
            func.coalesce(item_count_sub.c.n, 0).label("item_count"),
        )
        .outerjoin(item_count_sub, item_count_sub.c.collection_id == Collection.id)
        .where(Collection.user_id == user.id)
        .order_by(Collection.created_at.desc())
    )
    result = await db.execute(stmt)
    return [CollectionSummary(**r._mapping) for r in result.all()]


@router.post("", response_model=CollectionSummary)
async def create_collection(
    payload: CollectionCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="名稱不可為空")
    c = Collection(user_id=user.id, name=name, color=payload.color)
    db.add(c)
    await db.commit()
    await db.refresh(c)
    return CollectionSummary(id=c.id, name=c.name, color=c.color, created_at=c.created_at, item_count=0)


@router.patch("/{collection_id}", response_model=CollectionSummary)
async def update_collection(
    collection_id: uuid.UUID,
    payload: CollectionUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    c = await _get_owned_collection(db, user, collection_id)
    if payload.name is not None:
        n = payload.name.strip()
        if not n:
            raise HTTPException(status_code=400, detail="名稱不可為空")
        c.name = n
    if payload.color is not None:
        c.color = payload.color
    await db.commit()
    count_r = await db.execute(
        select(func.count()).select_from(CollectionItem).where(CollectionItem.collection_id == c.id)
    )
    return CollectionSummary(id=c.id, name=c.name, color=c.color, created_at=c.created_at, item_count=count_r.scalar() or 0)


@router.delete("/{collection_id}")
async def delete_collection(
    collection_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    c = await _get_owned_collection(db, user, collection_id)
    await db.delete(c)
    await db.commit()
    return {"ok": True}


@router.post("/{collection_id}/items")
async def add_item_to_collection(
    collection_id: uuid.UUID,
    payload: AddItemRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase / memo")
    c = await _get_owned_collection(db, user, collection_id)

    # Verify item exists and belongs to user
    model, _ = ITEM_MODELS[payload.item_type]
    r = await db.execute(
        select(model.id).join(DailyNote).where(model.id == payload.item_id, DailyNote.user_id == user.id)
    )
    if not r.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="找不到項目")

    # Skip if already in collection
    existing = await db.execute(
        select(CollectionItem.id).where(
            CollectionItem.collection_id == c.id,
            CollectionItem.item_type == payload.item_type,
            CollectionItem.item_id == payload.item_id,
        )
    )
    if existing.scalar_one_or_none():
        return {"ok": True, "already_present": True}

    db.add(CollectionItem(collection_id=c.id, item_type=payload.item_type, item_id=payload.item_id))
    await db.commit()
    return {"ok": True}


@router.delete("/{collection_id}/items/{item_type}/{item_id}")
async def remove_item_from_collection(
    collection_id: uuid.UUID,
    item_type: str,
    item_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    c = await _get_owned_collection(db, user, collection_id)
    r = await db.execute(
        select(CollectionItem).where(
            CollectionItem.collection_id == c.id,
            CollectionItem.item_type == item_type,
            CollectionItem.item_id == item_id,
        )
    )
    ci = r.scalar_one_or_none()
    if ci:
        await db.delete(ci)
        await db.commit()
    return {"ok": True}


@router.get("/{collection_id}/items/{item_type}")
async def list_collection_items_by_type(
    collection_id: uuid.UUID,
    item_type: str,
    q: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase / memo")
    await _get_owned_collection(db, user, collection_id)
    model, schema = ITEM_MODELS[item_type]

    # Subquery: ids of items in this collection with this type
    member_ids = (
        select(CollectionItem.item_id)
        .where(
            CollectionItem.collection_id == collection_id,
            CollectionItem.item_type == item_type,
        )
        .subquery()
    )

    stmt = (
        select(model, DailyNote.id, DailyNote.note_date, DailyNote.title, CollectionItem.added_at)
        .join(DailyNote, model.note_id == DailyNote.id)
        .join(CollectionItem, and_(
            CollectionItem.item_id == model.id,
            CollectionItem.item_type == item_type,
            CollectionItem.collection_id == collection_id,
        ))
        .where(DailyNote.user_id == user.id)
        .where(model.id.in_(select(member_ids.c.item_id)))
        .order_by(CollectionItem.added_at.desc())
    )
    if q:
        from app.routers.daily_notes import SEARCH_COLUMNS
        like = f"%{q}%"
        cols = [getattr(model, c).ilike(like) for c in SEARCH_COLUMNS[item_type]]
        stmt = stmt.where(or_(*cols))

    result = await db.execute(stmt)
    out = []
    for item, note_id, note_date, note_title, _added_at in result.all():
        data = {c.name: getattr(item, c.name) for c in item.__table__.columns}
        data["note_id"] = note_id
        data["note_date"] = note_date
        data["note_title"] = note_title
        out.append(schema(**data))
    return out
