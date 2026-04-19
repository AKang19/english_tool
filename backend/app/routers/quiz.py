"""Quiz endpoints: sample questions from daily-note items, grade answers, log attempts."""
import random
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    Collection,
    CollectionItem,
    DailyCorrection,
    DailyNote,
    DailyPhrase,
    DailyVocab,
    QuizAttempt,
    User,
)
from app.schemas import (
    QuizAttemptOut,
    QuizGradeRequest,
    QuizGradeResponse,
    QuizQuestion,
    QuizSampleRequest,
    QuizSampleResponse,
    QuizStatsOut,
)
from app.services.quiz_grading_service import grade_answer

router = APIRouter(prefix="/api/quiz", tags=["quiz"])

ITEM_MODELS = {
    "correction": DailyCorrection,
    "vocab": DailyVocab,
    "phrase": DailyPhrase,
}


def _build_prompt(item_type: str, direction: str | None, item) -> tuple[str, str]:
    """Return (prompt, expected) for a given item + direction."""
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


@router.post("/sample", response_model=QuizSampleResponse)
async def sample_quiz(
    payload: QuizSampleRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase")
    if payload.count <= 0:
        raise HTTPException(status_code=400, detail="count 必須大於 0")

    model = ITEM_MODELS[payload.item_type]

    stmt = (
        select(model, DailyNote.id, DailyNote.note_date, DailyNote.title)
        .join(DailyNote, model.note_id == DailyNote.id)
        .where(DailyNote.user_id == user.id)
    )

    rng = payload.range
    if rng.type == "starred":
        stmt = stmt.where(model.is_starred.is_(True))
    elif rng.type == "collection":
        if not rng.collection_id:
            raise HTTPException(status_code=400, detail="collection_id 必填")
        # Verify collection ownership
        owns = await db.execute(
            select(Collection.id).where(Collection.id == rng.collection_id, Collection.user_id == user.id)
        )
        if not owns.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="找不到收藏夾")
        member_ids = (
            select(CollectionItem.item_id)
            .where(
                CollectionItem.collection_id == rng.collection_id,
                CollectionItem.item_type == payload.item_type,
            )
        )
        stmt = stmt.where(model.id.in_(member_ids))
    elif rng.type == "date_range":
        if rng.date_from:
            stmt = stmt.where(DailyNote.note_date >= rng.date_from)
        if rng.date_to:
            stmt = stmt.where(DailyNote.note_date <= rng.date_to)
    elif rng.type != "all":
        raise HTTPException(status_code=400, detail="range.type 必須是 all / starred / collection / date_range")

    # For vocab/phrase, exclude items lacking the required side
    if payload.item_type in ("vocab", "phrase"):
        if payload.item_type == "vocab":
            stmt = stmt.where(model.chinese.isnot(None), model.chinese != "")
        else:
            stmt = stmt.where(model.chinese.isnot(None), model.chinese != "")

    result = await db.execute(stmt)
    rows = result.all()

    if not rows:
        return QuizSampleResponse(questions=[])

    # Shuffle and take count
    random.shuffle(rows)
    rows = rows[: payload.count]

    questions: list[QuizQuestion] = []
    for item, note_id, note_date, note_title in rows:
        if payload.item_type == "correction":
            direction = None
        elif payload.direction == "random":
            direction = random.choice(["en_to_zh", "zh_to_en"])
        else:
            direction = payload.direction
        prompt, expected = _build_prompt(payload.item_type, direction, item)
        if not prompt or not expected:
            continue
        questions.append(QuizQuestion(
            item_id=item.id,
            item_type=payload.item_type,
            direction=direction,
            prompt=prompt,
            expected=expected,
            note_id=note_id,
            note_date=note_date,
            note_title=note_title,
        ))

    return QuizSampleResponse(questions=questions)


@router.post("/grade", response_model=QuizGradeResponse)
async def grade_quiz(
    payload: QuizGradeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.grading_mode not in ("self", "llm"):
        raise HTTPException(status_code=400, detail="grading_mode 必須是 self / llm")
    if payload.item_type not in ITEM_MODELS:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase")

    # Verify item belongs to this user
    model = ITEM_MODELS[payload.item_type]
    own = await db.execute(
        select(model.id).join(DailyNote).where(model.id == payload.item_id, DailyNote.user_id == user.id)
    )
    if not own.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="找不到項目")

    feedback: str | None = None
    if payload.grading_mode == "self":
        if payload.self_result not in ("correct", "wrong", "unsure"):
            raise HTTPException(status_code=400, detail="self_result 必須是 correct / wrong / unsure")
        result = payload.self_result
    else:
        try:
            graded = await grade_answer(
                payload.item_type,
                payload.direction,
                payload.prompt,
                payload.expected,
                payload.user_answer,
            )
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"LLM 評分失敗：{e}")
        result = graded["result"]
        feedback = graded["feedback"]

    attempt = QuizAttempt(
        user_id=user.id,
        item_type=payload.item_type,
        item_id=payload.item_id,
        direction=payload.direction,
        prompt=payload.prompt,
        expected_answer=payload.expected,
        user_answer=payload.user_answer,
        result=result,
        graded_by=payload.grading_mode,
        llm_feedback=feedback,
    )
    db.add(attempt)
    await db.commit()
    await db.refresh(attempt)

    return QuizGradeResponse(
        result=result,
        feedback=feedback,
        expected=payload.expected,
        attempt_id=attempt.id,
    )


@router.get("/attempts", response_model=list[QuizAttemptOut])
async def list_attempts(
    item_type: str | None = Query(None),
    result: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(QuizAttempt)
        .where(QuizAttempt.user_id == user.id)
        .order_by(desc(QuizAttempt.created_at))
        .limit(limit)
        .offset(offset)
    )
    if item_type:
        stmt = stmt.where(QuizAttempt.item_type == item_type)
    if result:
        stmt = stmt.where(QuizAttempt.result == result)
    if date_from:
        stmt = stmt.where(func.date(QuizAttempt.created_at) >= date_from)
    if date_to:
        stmt = stmt.where(func.date(QuizAttempt.created_at) <= date_to)
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.get("/stats", response_model=QuizStatsOut)
async def quiz_stats(
    item_type: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    base = select(QuizAttempt).where(QuizAttempt.user_id == user.id)
    if item_type:
        base = base.where(QuizAttempt.item_type == item_type)

    total_r = await db.execute(select(func.count()).select_from(base.subquery()))
    total = total_r.scalar() or 0

    counts: dict[str, int] = {}
    for r in ("correct", "wrong", "unsure"):
        c_r = await db.execute(
            select(func.count()).select_from(base.where(QuizAttempt.result == r).subquery())
        )
        counts[r] = c_r.scalar() or 0

    last_r = await db.execute(
        select(QuizAttempt.created_at).select_from(QuizAttempt)
        .where(QuizAttempt.user_id == user.id)
        .order_by(desc(QuizAttempt.created_at))
        .limit(1)
    )
    last = last_r.scalar_one_or_none()

    return QuizStatsOut(
        total_attempts=total,
        correct=counts["correct"],
        wrong=counts["wrong"],
        unsure=counts["unsure"],
        last_attempt_at=last,
    )
