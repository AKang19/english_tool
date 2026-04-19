from __future__ import annotations

import datetime
import uuid

from pydantic import BaseModel


class CollectionCreate(BaseModel):
    name: str
    color: str | None = None


class CollectionUpdate(BaseModel):
    name: str | None = None
    color: str | None = None


class CollectionSummary(BaseModel):
    id: uuid.UUID
    name: str
    color: str | None = None
    created_at: datetime.datetime
    item_count: int


class AddItemRequest(BaseModel):
    item_type: str  # correction / vocab / phrase / memo
    item_id: uuid.UUID


class CollectionItemSummary(BaseModel):
    id: uuid.UUID
    item_type: str
    item_id: uuid.UUID
    added_at: datetime.datetime
