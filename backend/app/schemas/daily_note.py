from __future__ import annotations

import datetime
import uuid

from pydantic import BaseModel


class DailyCorrectionOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    original: str
    corrected: str
    explanation: str | None = None
    is_starred: bool = False

    model_config = {"from_attributes": True}


class DailyVocabOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    word: str
    chinese: str | None = None
    example: str | None = None
    kk_phonetic: str | None = None
    mnemonic_sentence: str | None = None
    mnemonic_story: str | None = None
    added_to_wordbook: bool = False
    is_starred: bool = False

    model_config = {"from_attributes": True}


class DailyPhraseOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    phrase: str
    chinese: str | None = None
    is_starred: bool = False

    model_config = {"from_attributes": True}


class DailyMemoOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    content: str
    is_starred: bool = False

    model_config = {"from_attributes": True}


# Cross-day list items: include note context

class CorrectionWithContext(DailyCorrectionOut):
    note_id: uuid.UUID
    note_date: str
    note_title: str


class VocabWithContext(DailyVocabOut):
    note_id: uuid.UUID
    note_date: str
    note_title: str


class PhraseWithContext(DailyPhraseOut):
    note_id: uuid.UUID
    note_date: str
    note_title: str


class MemoWithContext(DailyMemoOut):
    note_id: uuid.UUID
    note_date: str
    note_title: str


class StarToggleRequest(BaseModel):
    is_starred: bool


class DailyNoteSummary(BaseModel):
    id: uuid.UUID
    note_date: str
    title: str
    filename: str
    created_at: datetime.datetime
    correction_count: int
    vocab_count: int
    phrase_count: int
    memo_count: int


class DailyNoteOut(BaseModel):
    id: uuid.UUID
    note_date: str
    title: str
    filename: str
    created_at: datetime.datetime
    updated_at: datetime.datetime
    corrections: list[DailyCorrectionOut]
    vocabs: list[DailyVocabOut]
    phrases: list[DailyPhraseOut]
    memos: list[DailyMemoOut]

    model_config = {"from_attributes": True}


class AddVocabToWordbookRequest(BaseModel):
    word_group_id: uuid.UUID | None = None
    new_group_title: str | None = None
    new_group_saved_date: str | None = None
