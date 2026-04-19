"""Collection-related helpers.

Collections reference items polymorphically (item_type + item_id), so when an
underlying daily-note item is deleted, the dangling collection_items must be
cleaned up by the application.
"""
from sqlalchemy import delete, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CollectionItem, DailyNote


async def delete_orphan_refs_for_note(db: AsyncSession, note: DailyNote) -> None:
    """Delete collection_items that point to any child of the given DailyNote.

    Caller must have eagerly loaded note.corrections / vocabs / phrases / memos.
    Flushes pending collection_item deletes; caller commits.
    """
    pairs = (
        [("correction", c.id) for c in note.corrections]
        + [("vocab", v.id) for v in note.vocabs]
        + [("phrase", p.id) for p in note.phrases]
        + [("memo", m.id) for m in note.memos]
    )
    if not pairs:
        return
    await db.execute(
        delete(CollectionItem).where(
            tuple_(CollectionItem.item_type, CollectionItem.item_id).in_(pairs)
        )
    )
