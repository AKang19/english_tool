"""Quiz business logic: sample questions and verify item ownership.

Grading lives in quiz_grading_service (LLM side). This module handles the
database-driven parts so the router stays thin.
"""
import random
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Collection,
    CollectionItem,
    DailyCorrection,
    DailyNote,
    DailyPhrase,
    DailyVocab,
)
from app.schemas import QuizQuestion, QuizRange


QUIZ_ITEM_MODELS = {
    "correction": DailyCorrection,
    "vocab": DailyVocab,
    "phrase": DailyPhrase,
}


def _build_prompt(item_type: str, direction: str | None, item) -> tuple[str, str]:
    if item_type == "correction":
        return item.original, item.corrected
    if item_type == "vocab":
        if direction == "en_to_zh":
            return item.word, item.chinese or ""
        return item.chinese or "", item.word
    if item_type == "phrase":
        if direction == "en_to_zh":
            return item.phrase, item.chinese or ""
        return item.chinese or "", item.phrase
    raise ValueError(f"unknown item_type: {item_type}")


async def verify_item_owned_by(
    db: AsyncSession,
    user_id: uuid.UUID,
    item_type: str,
    item_id: uuid.UUID,
) -> None:
    """Raise LookupError if the given item does not belong to the user."""
    model = QUIZ_ITEM_MODELS[item_type]
    r = await db.execute(
        select(model.id).join(DailyNote).where(model.id == item_id, DailyNote.user_id == user_id)
    )
    if not r.scalar_one_or_none():
        raise LookupError("找不到項目")


async def sample_questions(
    db: AsyncSession,
    user_id: uuid.UUID,
    item_type: str,
    count: int,
    rng: QuizRange,
    direction: str,
) -> list[QuizQuestion]:
    """Sample up to `count` questions of the given type+range+direction.

    Raises ValueError on invalid input. Returns [] when no items match.
    """
    if item_type not in QUIZ_ITEM_MODELS:
        raise ValueError("item_type 必須是 correction / vocab / phrase")
    if count <= 0:
        raise ValueError("count 必須大於 0")

    model = QUIZ_ITEM_MODELS[item_type]
    stmt = (
        select(model, DailyNote.id, DailyNote.note_date, DailyNote.title)
        .join(DailyNote, model.note_id == DailyNote.id)
        .where(DailyNote.user_id == user_id)
    )

    if rng.type == "starred":
        stmt = stmt.where(model.is_starred.is_(True))
    elif rng.type == "collection":
        if not rng.collection_id:
            raise ValueError("collection_id 必填")
        owns = await db.execute(
            select(Collection.id).where(Collection.id == rng.collection_id, Collection.user_id == user_id)
        )
        if not owns.scalar_one_or_none():
            raise LookupError("找不到收藏夾")
        member_ids = (
            select(CollectionItem.item_id)
            .where(
                CollectionItem.collection_id == rng.collection_id,
                CollectionItem.item_type == item_type,
            )
        )
        stmt = stmt.where(model.id.in_(member_ids))
    elif rng.type == "date_range":
        if rng.date_from:
            stmt = stmt.where(DailyNote.note_date >= rng.date_from)
        if rng.date_to:
            stmt = stmt.where(DailyNote.note_date <= rng.date_to)
    elif rng.type != "all":
        raise ValueError("range.type 必須是 all / starred / collection / date_range")

    # vocab/phrase require a Chinese side
    if item_type in ("vocab", "phrase"):
        stmt = stmt.where(model.chinese.isnot(None), model.chinese != "")

    result = await db.execute(stmt)
    rows = result.all()
    if not rows:
        return []

    random.shuffle(rows)
    rows = rows[:count]

    questions: list[QuizQuestion] = []
    for item, note_id, note_date, note_title in rows:
        if item_type == "correction":
            chosen_direction = None
        elif direction == "random":
            chosen_direction = random.choice(["en_to_zh", "zh_to_en"])
        else:
            chosen_direction = direction
        prompt, expected = _build_prompt(item_type, chosen_direction, item)
        if not prompt or not expected:
            continue
        questions.append(QuizQuestion(
            item_id=item.id,
            item_type=item_type,
            direction=chosen_direction,
            prompt=prompt,
            expected=expected,
            note_id=note_id,
            note_date=note_date,
            note_title=note_title,
        ))
    return questions
