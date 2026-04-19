/**
 * Shared label mappings for review types and time periods.
 */
export const TYPE_LABELS: Record<string, string> = {
  forget: "忘記",
  unsure: "不確定",
  remember: "記得",
};

export const PERIOD_LABELS: Record<string, string> = {
  today: "本日",
  week: "本週",
  month: "本月",
  quarter: "本季",
  all: "全部",
};

export const SPEAKER_COLORS: Record<string, string> = {
  A: "blue",
  B: "green",
  C: "orange",
  D: "purple",
};

/** Shared labels for daily-note item types (Parts 1-4), used by the daily notes page and quiz page. */
export const DAILY_PART_LABELS: Record<string, string> = {
  correction: "Part 1 · 用法更正",
  vocab: "Part 2 · 字彙整理",
  phrase: "Part 3 · 常見語句",
  memo: "Part 4 · 記下來的事項",
};

export const QUIZ_RESULT_LABELS: Record<string, string> = {
  correct: "答對",
  wrong: "答錯",
  unsure: "不確定",
};

export const QUIZ_RESULT_COLORS: Record<string, string> = {
  correct: "green",
  wrong: "red",
  unsure: "gold",
};
