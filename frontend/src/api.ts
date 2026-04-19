import axios from "axios";

const api = axios.create({
  baseURL: "http://localhost:8000/api",
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      window.location.reload();
    }
    return Promise.reject(error);
  }
);

export interface WordGenerateRequest {
  english: string;
  need_chinese: boolean;
  need_kk: boolean;
  need_example: boolean;
  need_mnemonic: boolean;
}

export interface WordResult {
  key?: string;
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  example_sentence: string | null;
  mnemonic: string | null;
  mnemonic_options?: string[] | null;
}

export interface WordGroupSummary {
  id: string;
  title: string;
  saved_date: string;
  created_at: string;
  word_count: number;
}

export interface WordOut {
  id: string;
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  mnemonic: string | null;
  example_sentence: string | null;
  sort_order: number;
  marked_for_review: boolean;
}

export interface WordGroupOut {
  id: string;
  title: string;
  saved_date: string;
  created_at: string;
  words: WordOut[];
}

export async function generateWords(words: WordGenerateRequest[], force = false): Promise<WordResult[]> {
  const res = await api.post("/generate", { words, force });
  return res.data.results;
}

export async function saveWordGroup(data: {
  title: string;
  saved_date: string;
  words: {
    english: string;
    chinese?: string | null;
    kk_phonetic?: string | null;
    mnemonic?: string | null;
    example_sentence?: string | null;
    sort_order: number;
  }[];
}): Promise<WordGroupOut> {
  const res = await api.post("/word-groups", data);
  return res.data;
}

export async function listWordGroups(params?: {
  title?: string;
  date_from?: string;
  date_to?: string;
}): Promise<WordGroupSummary[]> {
  const res = await api.get("/word-groups", { params });
  return res.data;
}

export async function getWordGroup(id: string): Promise<WordGroupOut> {
  const res = await api.get(`/word-groups/${id}`);
  return res.data;
}

export async function updateWord(
  wordId: string,
  data: Partial<Pick<WordOut, "english" | "chinese" | "kk_phonetic" | "mnemonic" | "example_sentence">>
): Promise<WordOut> {
  const res = await api.put(`/words/${wordId}`, data);
  return res.data;
}

export async function deleteWordGroup(id: string): Promise<void> {
  await api.delete(`/word-groups/${id}`);
}

export interface CsvUploadResponse {
  words: WordResult[];
  detected_columns: Record<string, string>;
}

export async function uploadCsv(file: File): Promise<CsvUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await api.post("/upload-csv", formData);
  return res.data;
}

export interface WordSearchResult extends WordOut {
  group_title: string;
  group_saved_date: string;
}

export async function searchWords(q: string): Promise<WordSearchResult[]> {
  const res = await api.get("/search-words", { params: { q } });
  return res.data;
}

// --- Article ---

export interface ArticleSentence {
  speaker: string | null;
  text: string;
  chinese: string | null;
}

export interface GenerateArticleResponse {
  title: string;
  sentences: ArticleSentence[];
  used_words: string[];
}

export async function generateArticle(data: {
  words: string[];
  mode: string;
  ratio: number;
}): Promise<GenerateArticleResponse> {
  const res = await api.post("/generate-article", data);
  return res.data;
}

export async function downloadAudio(sentences: ArticleSentence[]): Promise<Blob> {
  const res = await api.post("/generate-audio", { sentences }, { responseType: "blob" });
  return res.data;
}

export async function downloadVideo(sentences: ArticleSentence[]): Promise<Blob> {
  const res = await api.post("/generate-video", { sentences }, { responseType: "blob", timeout: 300000 });
  return res.data;
}

export async function batchMarkWords(wordIds: string[], marked: boolean): Promise<void> {
  await api.put("/words/batch-mark", { word_ids: wordIds, marked });
}

export interface ReviewVideoWord {
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  mnemonic: string | null;
}

export async function generateReviewVideo(words: ReviewVideoWord[]): Promise<Blob> {
  const res = await api.post("/generate-review-video", { words }, { responseType: "blob", timeout: 600000 });
  return res.data;
}

export interface ArticleSummary {
  id: string;
  title: string;
  mode: string;
  created_at: string;
}

export interface ArticleDetail extends GenerateArticleResponse {
  id: string;
  input_words: string[];
  mode: string;
  ratio: number;
  created_at: string;
}

export async function saveArticle(data: {
  title: string;
  input_words: string[];
  mode: string;
  ratio: number;
  sentences: ArticleSentence[];
  used_words: string[];
}): Promise<ArticleDetail> {
  const res = await api.post("/articles", data);
  return res.data;
}

export async function listArticles(): Promise<ArticleSummary[]> {
  const res = await api.get("/articles");
  return res.data;
}

export async function getArticle(id: string): Promise<ArticleDetail> {
  const res = await api.get(`/articles/${id}`);
  return res.data;
}

export async function deleteArticle(id: string): Promise<void> {
  await api.delete(`/articles/${id}`);
}

// --- Review ---

export interface ReviewWord {
  id: string;
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  mnemonic: string | null;
  example_sentence: string | null;
}

export async function getReviewWords(source: string, count: number): Promise<ReviewWord[]> {
  const res = await api.get("/review/words", { params: { source, count } });
  return res.data;
}

export async function logReview(wordId: string, result: string): Promise<void> {
  await api.post("/review/log", { word_id: wordId, result });
}

export interface ReviewWordStat {
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  mnemonic: string | null;
  count: number;
}

export interface TimePeriodStats {
  today: ReviewWordStat[];
  week: ReviewWordStat[];
  month: ReviewWordStat[];
  quarter: ReviewWordStat[];
  all: ReviewWordStat[];
}

export interface WeeklyStat {
  week_start: string;
  week_end: string;
  remember: number;
  unsure: number;
  forget: number;
  total: number;
}

export interface ReviewStats {
  total_reviews: number;
  remember_count: number;
  unsure_count: number;
  forget_count: number;
  remember_words: TimePeriodStats;
  unsure_words: TimePeriodStats;
  forget_words: TimePeriodStats;
  weekly_trend: WeeklyStat[];
}

export interface ExportWord {
  english: string;
  chinese: string | null;
  kk_phonetic: string | null;
  mnemonic: string | null;
  example_sentence: string | null;
  count: number;
}

export async function exportTopWords(params: {
  result_type: string;
  period: string;
  limit: number;
}): Promise<ExportWord[]> {
  const res = await api.get("/review/export", { params });
  return res.data;
}

export async function getReviewStats(): Promise<ReviewStats> {
  const res = await api.get("/review/stats");
  return res.data;
}

export interface RecentFile {
  id: string;
  filename: string;
  file_type: string;
  created_at: string;
}

export async function getRecentFiles(): Promise<RecentFile[]> {
  const res = await api.get("/recent-files");
  return res.data;
}

export async function sendEmail(data: {
  to: string;
  subject?: string;
  group_ids?: string[];
  article_ids?: string[];
  file_ids?: string[];
  custom_text?: string;
}): Promise<void> {
  await api.post("/send-email", data);
}

// --- Daily Notes ---

export interface DailyCorrection {
  id: string;
  sort_order: number;
  original: string;
  corrected: string;
  explanation: string | null;
  is_starred: boolean;
}

export interface DailyVocab {
  id: string;
  sort_order: number;
  word: string;
  chinese: string | null;
  example: string | null;
  kk_phonetic: string | null;
  mnemonic_sentence: string | null;
  mnemonic_story: string | null;
  added_to_wordbook: boolean;
  is_starred: boolean;
}

export interface DailyPhrase {
  id: string;
  sort_order: number;
  phrase: string;
  chinese: string | null;
  is_starred: boolean;
}

export interface DailyMemo {
  id: string;
  sort_order: number;
  content: string;
  is_starred: boolean;
}

export type DailyItemType = "correction" | "vocab" | "phrase" | "memo";

export interface NoteContext {
  note_id: string;
  note_date: string;
  note_title: string;
}

export type CorrectionWithContext = DailyCorrection & NoteContext;
export type VocabWithContext = DailyVocab & NoteContext;
export type PhraseWithContext = DailyPhrase & NoteContext;
export type MemoWithContext = DailyMemo & NoteContext;

export interface DailyNoteSummary {
  id: string;
  note_date: string;
  title: string;
  filename: string;
  created_at: string;
  correction_count: number;
  vocab_count: number;
  phrase_count: number;
  memo_count: number;
}

export interface DailyNote {
  id: string;
  note_date: string;
  title: string;
  filename: string;
  created_at: string;
  updated_at: string;
  corrections: DailyCorrection[];
  vocabs: DailyVocab[];
  phrases: DailyPhrase[];
  memos: DailyMemo[];
}

export async function uploadDailyNote(
  file: File,
  opts: { note_date?: string; title?: string; overwrite?: boolean } = {}
): Promise<DailyNote> {
  const formData = new FormData();
  formData.append("file", file);
  if (opts.note_date) formData.append("note_date", opts.note_date);
  if (opts.title) formData.append("title", opts.title);
  if (opts.overwrite) formData.append("overwrite", "true");
  const res = await api.post("/daily-notes/upload", formData);
  return res.data;
}

export async function listDailyNotes(params?: { date_from?: string; date_to?: string }): Promise<DailyNoteSummary[]> {
  const res = await api.get("/daily-notes", { params });
  return res.data;
}

export async function getDailyNote(id: string): Promise<DailyNote> {
  const res = await api.get(`/daily-notes/${id}`);
  return res.data;
}

export async function deleteDailyNote(id: string): Promise<void> {
  await api.delete(`/daily-notes/${id}`);
}

export async function addVocabToWordbook(
  vocabId: string,
  data: { word_group_id?: string; new_group_title?: string; new_group_saved_date?: string }
): Promise<{ ok: boolean; group_id: string }> {
  const res = await api.post(`/daily-notes/vocabs/${vocabId}/add-to-wordbook`, data);
  return res.data;
}

export async function listItemsByType<T extends "correction" | "vocab" | "phrase" | "memo">(
  type: T,
  opts: { starredOnly?: boolean; q?: string; date_from?: string; date_to?: string } = {}
): Promise<
  T extends "correction" ? CorrectionWithContext[] :
  T extends "vocab" ? VocabWithContext[] :
  T extends "phrase" ? PhraseWithContext[] :
  MemoWithContext[]
> {
  const res = await api.get(`/daily-notes/items/${type}`, {
    params: {
      starred_only: opts.starredOnly ?? false,
      q: opts.q || undefined,
      date_from: opts.date_from || undefined,
      date_to: opts.date_to || undefined,
    },
  });
  return res.data;
}

export async function toggleItemStar(
  type: DailyItemType,
  itemId: string,
  isStarred: boolean
): Promise<{ ok: boolean; is_starred: boolean }> {
  const res = await api.patch(`/daily-notes/items/${type}/${itemId}/star`, { is_starred: isStarred });
  return res.data;
}

// --- Collections ---

export interface Collection {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
  item_count: number;
}

export async function listCollections(): Promise<Collection[]> {
  const res = await api.get("/collections");
  return res.data;
}

export async function createCollection(name: string, color?: string | null): Promise<Collection> {
  const res = await api.post("/collections", { name, color });
  return res.data;
}

export async function updateCollection(id: string, data: { name?: string; color?: string | null }): Promise<Collection> {
  const res = await api.patch(`/collections/${id}`, data);
  return res.data;
}

export async function deleteCollection(id: string): Promise<void> {
  await api.delete(`/collections/${id}`);
}

export async function addItemToCollection(collectionId: string, itemType: DailyItemType, itemId: string): Promise<void> {
  await api.post(`/collections/${collectionId}/items`, { item_type: itemType, item_id: itemId });
}

export async function removeItemFromCollection(collectionId: string, itemType: DailyItemType, itemId: string): Promise<void> {
  await api.delete(`/collections/${collectionId}/items/${itemType}/${itemId}`);
}

export async function listCollectionItems<T extends "correction" | "vocab" | "phrase" | "memo">(
  collectionId: string,
  type: T,
  q?: string
): Promise<
  T extends "correction" ? CorrectionWithContext[] :
  T extends "vocab" ? VocabWithContext[] :
  T extends "phrase" ? PhraseWithContext[] :
  MemoWithContext[]
> {
  const res = await api.get(`/collections/${collectionId}/items/${type}`, { params: { q: q || undefined } });
  return res.data;
}

// --- Quiz ---

export type QuizItemType = "correction" | "vocab" | "phrase";
export type QuizDirection = "en_to_zh" | "zh_to_en";
export type QuizGradingMode = "self" | "llm";
export type QuizResult = "correct" | "wrong" | "unsure";

export interface QuizRange {
  type: "all" | "starred" | "collection" | "date_range";
  collection_id?: string;
  date_from?: string;
  date_to?: string;
}

export interface QuizQuestion {
  item_id: string;
  item_type: QuizItemType;
  direction: QuizDirection | null;
  prompt: string;
  expected: string;
  note_id: string;
  note_date: string;
  note_title: string;
}

export async function sampleQuiz(params: {
  item_type: QuizItemType;
  count: number;
  range: QuizRange;
  direction?: "random" | QuizDirection;
}): Promise<{ questions: QuizQuestion[] }> {
  const res = await api.post("/quiz/sample", params);
  return res.data;
}

export async function gradeQuiz(params: {
  item_type: QuizItemType;
  item_id: string;
  direction: QuizDirection | null;
  prompt: string;
  expected: string;
  user_answer: string;
  grading_mode: QuizGradingMode;
  self_result?: QuizResult;
}): Promise<{ result: QuizResult; feedback: string | null; expected: string; attempt_id: string }> {
  const res = await api.post("/quiz/grade", params);
  return res.data;
}

export interface QuizStats {
  total_attempts: number;
  correct: number;
  wrong: number;
  unsure: number;
  last_attempt_at: string | null;
}

export async function getQuizStats(itemType?: QuizItemType): Promise<QuizStats> {
  const res = await api.get("/quiz/stats", { params: { item_type: itemType } });
  return res.data;
}

export interface QuizAttempt {
  id: string;
  item_type: QuizItemType;
  item_id: string;
  direction: QuizDirection | null;
  prompt: string;
  expected_answer: string;
  user_answer: string;
  result: QuizResult;
  graded_by: QuizGradingMode;
  llm_feedback: string | null;
  created_at: string;
}

export async function listQuizAttempts(params: {
  item_type?: QuizItemType;
  result?: QuizResult;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<QuizAttempt[]> {
  const res = await api.get("/quiz/attempts", { params });
  return res.data;
}

// --- Daily Notes export ---

export type ExportFormat = "csv" | "pdf";
export type ExportRangeType = "all" | "date_range" | "collection" | "starred" | "single_date";
export type ExportGroupBy = "date" | "type";

export async function exportDailyNotes(params: {
  format: ExportFormat;
  parts: string;
  range_type: ExportRangeType;
  date_from?: string;
  date_to?: string;
  collection_id?: string;
  group_by: ExportGroupBy;
}): Promise<{ blob: Blob; filename: string }> {
  const res = await api.get("/daily-notes/export", { params, responseType: "blob" });
  const cd = res.headers["content-disposition"] || "";
  let filename = `daily_notes.${params.format}`;
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  if (m) filename = decodeURIComponent(m[1]);
  return { blob: new Blob([res.data]), filename };
}

export default api;
