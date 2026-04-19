"""add is_starred to daily items

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-04-19 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, Sequence[str], None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for table in ('daily_corrections', 'daily_vocabs', 'daily_phrases', 'daily_memos'):
        op.add_column(
            table,
            sa.Column('is_starred', sa.Boolean(), server_default='false', nullable=False),
        )


def downgrade() -> None:
    for table in ('daily_corrections', 'daily_vocabs', 'daily_phrases', 'daily_memos'):
        op.drop_column(table, 'is_starred')
