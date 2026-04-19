"""add daily notes tables

Revision ID: a1b2c3d4e5f6
Revises: 01b468e40294
Create Date: 2026-04-18 23:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = '01b468e40294'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'daily_notes',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('user_id', sa.UUID(), nullable=False),
        sa.Column('note_date', sa.String(length=10), nullable=False),
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('filename', sa.String(length=255), nullable=False),
        sa.Column('raw_content', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_daily_notes_user_date', 'daily_notes', ['user_id', 'note_date'])

    op.create_table(
        'daily_corrections',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('note_id', sa.UUID(), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('original', sa.Text(), nullable=False),
        sa.Column('corrected', sa.Text(), nullable=False),
        sa.Column('explanation', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['note_id'], ['daily_notes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table(
        'daily_vocabs',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('note_id', sa.UUID(), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('word', sa.String(length=255), nullable=False),
        sa.Column('chinese', sa.Text(), nullable=True),
        sa.Column('example', sa.Text(), nullable=True),
        sa.Column('kk_phonetic', sa.String(length=255), nullable=True),
        sa.Column('mnemonic_sentence', sa.Text(), nullable=True),
        sa.Column('mnemonic_story', sa.Text(), nullable=True),
        sa.Column('added_to_wordbook', sa.Boolean(), server_default='false', nullable=False),
        sa.ForeignKeyConstraint(['note_id'], ['daily_notes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table(
        'daily_phrases',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('note_id', sa.UUID(), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('phrase', sa.Text(), nullable=False),
        sa.Column('chinese', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['note_id'], ['daily_notes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table(
        'daily_memos',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('note_id', sa.UUID(), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(['note_id'], ['daily_notes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade() -> None:
    op.drop_table('daily_memos')
    op.drop_table('daily_phrases')
    op.drop_table('daily_vocabs')
    op.drop_table('daily_corrections')
    op.drop_index('ix_daily_notes_user_date', table_name='daily_notes')
    op.drop_table('daily_notes')
