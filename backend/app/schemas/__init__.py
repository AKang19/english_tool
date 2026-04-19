"""Centralized schema definitions."""

from app.schemas.auth import UserOut
from app.schemas.word import (
    GenerateRequest,
    GenerateResponse,
    WordCreate,
    WordGenerateRequest,
    WordGenerateResult,
    WordGroupCreate,
    WordGroupOut,
    WordGroupSummary,
    WordOut,
    WordSearchResult,
    WordUpdate,
)
from app.schemas.article import (
    ArticleOut,
    ArticlePdfRequest,
    ArticleSummary,
    AudioVideoRequest,
    GenerateArticleRequest,
    GenerateArticleResponse,
    ReviewVideoRequest,
    ReviewWord,
    SaveArticleRequest,
    Sentence,
)
from app.schemas.review import (
    ExportWordOut,
    LogReviewRequest,
    ReviewStatsOut,
    ReviewWordOut,
    ReviewWordStat,
    TimePeriodStats,
    WeeklyStat,
)
from app.schemas.email import FileOut, SendEmailRequest
from app.schemas.daily_note import (
    AddVocabToWordbookRequest,
    CorrectionWithContext,
    DailyCorrectionOut,
    DailyMemoOut,
    DailyNoteOut,
    DailyNoteSummary,
    DailyPhraseOut,
    DailyVocabOut,
    MemoWithContext,
    PhraseWithContext,
    StarToggleRequest,
    VocabWithContext,
)
from app.schemas.collection import (
    AddItemRequest,
    CollectionCreate,
    CollectionItemSummary,
    CollectionSummary,
    CollectionUpdate,
)
from app.schemas.quiz import (
    QuizAttemptOut,
    QuizGradeRequest,
    QuizGradeResponse,
    QuizQuestion,
    QuizRange,
    QuizSampleRequest,
    QuizSampleResponse,
    QuizStatsOut,
)

__all__ = [
    # Auth
    "UserOut",
    # Word
    "GenerateRequest", "GenerateResponse", "WordCreate", "WordGenerateRequest",
    "WordGenerateResult", "WordGroupCreate", "WordGroupOut", "WordGroupSummary",
    "WordOut", "WordSearchResult", "WordUpdate",
    # Article
    "ArticleOut", "ArticlePdfRequest", "ArticleSummary", "AudioVideoRequest",
    "GenerateArticleRequest", "GenerateArticleResponse", "ReviewVideoRequest",
    "ReviewWord", "SaveArticleRequest", "Sentence",
    # Review
    "ExportWordOut", "LogReviewRequest", "ReviewStatsOut", "ReviewWordOut",
    "ReviewWordStat", "TimePeriodStats", "WeeklyStat",
    # Email
    "FileOut", "SendEmailRequest",
    # Daily Note
    "AddVocabToWordbookRequest", "CorrectionWithContext", "DailyCorrectionOut",
    "DailyMemoOut", "DailyNoteOut", "DailyNoteSummary", "DailyPhraseOut",
    "DailyVocabOut", "MemoWithContext", "PhraseWithContext", "StarToggleRequest",
    "VocabWithContext",
    # Collection
    "AddItemRequest", "CollectionCreate", "CollectionItemSummary", "CollectionSummary",
    "CollectionUpdate",
    # Quiz
    "QuizAttemptOut", "QuizGradeRequest", "QuizGradeResponse", "QuizQuestion",
    "QuizRange", "QuizSampleRequest", "QuizSampleResponse", "QuizStatsOut",
]
