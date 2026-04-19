"""Quiz endpoints: sample questions from daily-note items, grade answers, log attempts."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import QuizAttempt, User
from app.schemas import (
    QuizAttemptOut,
    QuizGradeRequest,
    QuizGradeResponse,
    QuizSampleRequest,
    QuizSampleResponse,
    QuizStatsOut,
)
from app.services.quiz_grading_service import grade_answer
from app.services.quiz_service import sample_questions, verify_item_owned_by

router = APIRouter(prefix="/api/quiz", tags=["quiz"])


@router.post("/sample", response_model=QuizSampleResponse)
async def sample_quiz(
    payload: QuizSampleRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        questions = await sample_questions(
            db, user.id, payload.item_type, payload.count, payload.range, payload.direction,
        )
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return QuizSampleResponse(questions=questions)


@router.post("/grade", response_model=QuizGradeResponse)
async def grade_quiz(
    payload: QuizGradeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.grading_mode not in ("self", "llm"):
        raise HTTPException(status_code=400, detail="grading_mode 必須是 self / llm")

    try:
        await verify_item_owned_by(db, user.id, payload.item_type, payload.item_id)
    except KeyError:
        raise HTTPException(status_code=400, detail="item_type 必須是 correction / vocab / phrase")
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))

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
