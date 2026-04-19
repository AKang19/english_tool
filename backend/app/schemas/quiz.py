from __future__ import annotations

import datetime
import uuid

from pydantic import BaseModel


class QuizRange(BaseModel):
    type: str  # all / starred / collection / date_range
    collection_id: uuid.UUID | None = None
    date_from: str | None = None
    date_to: str | None = None


class QuizSampleRequest(BaseModel):
    item_type: str  # correction / vocab / phrase
    count: int = 10
    range: QuizRange
    direction: str = "random"  # random / en_to_zh / zh_to_en (only used for vocab/phrase)


class QuizQuestion(BaseModel):
    item_id: uuid.UUID
    item_type: str
    direction: str | None = None  # for vocab/phrase
    prompt: str
    expected: str
    note_id: uuid.UUID
    note_date: str
    note_title: str


class QuizSampleResponse(BaseModel):
    questions: list[QuizQuestion]


class QuizGradeRequest(BaseModel):
    item_type: str
    item_id: uuid.UUID
    direction: str | None = None
    prompt: str
    expected: str
    user_answer: str
    grading_mode: str  # self / llm
    self_result: str | None = None  # if grading_mode=self


class QuizGradeResponse(BaseModel):
    result: str  # correct / wrong / unsure
    feedback: str | None = None  # only when graded_by=llm
    expected: str
    attempt_id: uuid.UUID


class QuizStatsOut(BaseModel):
    total_attempts: int
    correct: int
    wrong: int
    unsure: int
    last_attempt_at: datetime.datetime | None = None


class QuizAttemptOut(BaseModel):
    id: uuid.UUID
    item_type: str
    item_id: uuid.UUID
    direction: str | None = None
    prompt: str
    expected_answer: str
    user_answer: str
    result: str
    graded_by: str
    llm_feedback: str | None = None
    created_at: datetime.datetime

    model_config = {"from_attributes": True}
