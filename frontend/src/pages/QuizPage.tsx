import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  message,
  Progress,
  Radio,
  Select,
  Space,
  Spin,
  Statistic,
  Tag,
  Typography,
} from "antd";
import {
  CheckOutlined,
  CloseOutlined,
  QuestionCircleOutlined,
  RedoOutlined,
} from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import {
  gradeQuiz,
  listCollections,
  sampleQuiz,
  type Collection,
  type QuizDirection,
  type QuizGradingMode,
  type QuizItemType,
  type QuizQuestion,
  type QuizResult,
} from "../api";

const { Title, Text, Paragraph } = Typography;

const ITEM_TYPE_LABEL: Record<QuizItemType, string> = {
  correction: "Part 1 · 用法更正",
  vocab: "Part 2 · 字彙",
  phrase: "Part 3 · 常見語句",
};

const RESULT_LABEL: Record<QuizResult, string> = {
  correct: "答對",
  wrong: "答錯",
  unsure: "不確定",
};

const RESULT_COLOR: Record<QuizResult, string> = {
  correct: "green",
  wrong: "red",
  unsure: "gold",
};

// ---------- Word-level diff (LCS) — duplicated from DailyNotesPage ----------

type DiffToken = { type: "equal" | "added" | "removed"; text: string };

function tokenize(s: string): string[] {
  return s.match(/\w+|\s+|[^\w\s]+/g) ?? [];
}

function diffTokens(a: string[], b: string[]): DiffToken[] {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffToken[] = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ type: "equal", text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: "removed", text: a[i] }); i++; }
    else { out.push({ type: "added", text: b[j] }); j++; }
  }
  while (i < m) out.push({ type: "removed", text: a[i++] });
  while (j < n) out.push({ type: "added", text: b[j++] });
  return out;
}

function DiffCompare({ left, right, leftLabel = "你寫的", rightLabel = "標準答案" }: { left: string; right: string; leftLabel?: string; rightLabel?: string }) {
  const tokens = useMemo(() => diffTokens(tokenize(left), tokenize(right)), [left, right]);
  return (
    <div style={{ lineHeight: 1.8 }}>
      <div style={{ marginBottom: 4 }}>
        <Tag color="red">{leftLabel}</Tag>
        <span style={{ marginLeft: 4 }}>
          {tokens.map((t, idx) => {
            if (t.type === "added") return null;
            const style: React.CSSProperties = t.type === "removed"
              ? { backgroundColor: "#ffccc7", textDecoration: "line-through", color: "#a8071a", padding: "0 2px", borderRadius: 2 }
              : {};
            return <span key={idx} style={style}>{t.text}</span>;
          })}
        </span>
      </div>
      <div>
        <Tag color="green">{rightLabel}</Tag>
        <span style={{ marginLeft: 4 }}>
          {tokens.map((t, idx) => {
            if (t.type === "removed") return null;
            const style: React.CSSProperties = t.type === "added"
              ? { backgroundColor: "#d9f7be", fontWeight: 600, color: "#135200", padding: "0 2px", borderRadius: 2 }
              : {};
            return <span key={idx} style={style}>{t.text}</span>;
          })}
        </span>
      </div>
    </div>
  );
}

// ---------- Types ----------

type Mode = "config" | "active" | "summary";

interface QuizAnswer {
  question: QuizQuestion;
  user_answer: string;
  result: QuizResult;
  feedback: string | null;
  expected: string;
}

interface QuizConfig {
  itemType: QuizItemType;
  count: number;
  rangeType: "all" | "starred" | "collection" | "date_range";
  collectionId: string | null;
  dateRange: [string, string] | null;
  gradingMode: QuizGradingMode;
  direction: "random" | QuizDirection;
}

const DEFAULT_CONFIG: QuizConfig = {
  itemType: "vocab",
  count: 10,
  rangeType: "all",
  collectionId: null,
  dateRange: null,
  gradingMode: "self",
  direction: "random",
};

// ---------- Page ----------

export default function QuizPage() {
  const [mode, setMode] = useState<Mode>("config");
  const [config, setConfig] = useState<QuizConfig>(DEFAULT_CONFIG);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState("");
  const [revealed, setRevealed] = useState<{ result: QuizResult; feedback: string | null; expected: string } | null>(null);
  const [grading, setGrading] = useState(false);
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);

  useEffect(() => {
    listCollections().then(setCollections).catch(() => setCollections([]));
  }, []);

  const startQuiz = async () => {
    setLoadingQuestions(true);
    try {
      const res = await sampleQuiz({
        item_type: config.itemType,
        count: config.count,
        range: {
          type: config.rangeType,
          collection_id: config.rangeType === "collection" ? (config.collectionId ?? undefined) : undefined,
          date_from: config.rangeType === "date_range" ? (config.dateRange?.[0] ?? undefined) : undefined,
          date_to: config.rangeType === "date_range" ? (config.dateRange?.[1] ?? undefined) : undefined,
        },
        direction: config.direction,
      });
      if (!res.questions.length) {
        message.warning("找不到符合條件的題目");
        return;
      }
      setQuestions(res.questions);
      setIndex(0);
      setUserAnswer("");
      setRevealed(null);
      setAnswers([]);
      setMode("active");
    } catch (e: any) {
      message.error("抽題失敗：" + (e?.response?.data?.detail || e.message));
    } finally {
      setLoadingQuestions(false);
    }
  };

  const currentQuestion = questions[index];

  const submitForLLM = async () => {
    if (!currentQuestion) return;
    if (!userAnswer.trim()) {
      message.warning("請先填寫答案");
      return;
    }
    setGrading(true);
    try {
      const res = await gradeQuiz({
        item_type: currentQuestion.item_type,
        item_id: currentQuestion.item_id,
        direction: currentQuestion.direction,
        prompt: currentQuestion.prompt,
        expected: currentQuestion.expected,
        user_answer: userAnswer,
        grading_mode: "llm",
      });
      setRevealed({ result: res.result, feedback: res.feedback, expected: res.expected });
    } catch (e: any) {
      message.error("評分失敗：" + (e?.response?.data?.detail || e.message));
    } finally {
      setGrading(false);
    }
  };

  const revealForSelf = () => {
    if (!currentQuestion) return;
    setRevealed({ result: "unsure", feedback: null, expected: currentQuestion.expected });
  };

  const submitSelfGrade = async (selfResult: QuizResult) => {
    if (!currentQuestion || !revealed) return;
    setGrading(true);
    try {
      const res = await gradeQuiz({
        item_type: currentQuestion.item_type,
        item_id: currentQuestion.item_id,
        direction: currentQuestion.direction,
        prompt: currentQuestion.prompt,
        expected: currentQuestion.expected,
        user_answer: userAnswer,
        grading_mode: "self",
        self_result: selfResult,
      });
      finalizeAnswer(res.result, null, res.expected);
    } catch (e: any) {
      message.error("儲存失敗：" + (e?.response?.data?.detail || e.message));
    } finally {
      setGrading(false);
    }
  };

  const finalizeAnswer = (result: QuizResult, feedback: string | null, expected: string) => {
    if (!currentQuestion) return;
    setAnswers((prev) => [...prev, {
      question: currentQuestion,
      user_answer: userAnswer,
      result,
      feedback,
      expected,
    }]);
    nextQuestion();
  };

  const nextQuestion = () => {
    if (index + 1 >= questions.length) {
      setMode("summary");
      return;
    }
    setIndex(index + 1);
    setUserAnswer("");
    setRevealed(null);
  };

  const advanceAfterLLM = () => {
    if (!revealed) return;
    finalizeAnswer(revealed.result, revealed.feedback, revealed.expected);
  };

  const restart = () => {
    setMode("config");
    setQuestions([]);
    setIndex(0);
    setUserAnswer("");
    setRevealed(null);
    setAnswers([]);
  };

  // ---------- Renders ----------

  if (mode === "config") {
    return (
      <div style={{ maxWidth: 700, margin: "0 auto", padding: 24 }}>
        <Title level={2}>測驗</Title>
        <Paragraph type="secondary">
          從每日筆記的內容隨機抽題並自我評分（或交給 AI 評分）。
        </Paragraph>
        <Card>
          <Form layout="vertical">
            <Form.Item label="考試項目">
              <Radio.Group
                value={config.itemType}
                onChange={(e) => setConfig({ ...config, itemType: e.target.value })}
              >
                <Radio.Button value="correction">{ITEM_TYPE_LABEL.correction}</Radio.Button>
                <Radio.Button value="vocab">{ITEM_TYPE_LABEL.vocab}</Radio.Button>
                <Radio.Button value="phrase">{ITEM_TYPE_LABEL.phrase}</Radio.Button>
              </Radio.Group>
            </Form.Item>

            {config.itemType !== "correction" && (
              <Form.Item label="出題方向">
                <Radio.Group
                  value={config.direction}
                  onChange={(e) => setConfig({ ...config, direction: e.target.value })}
                >
                  <Radio.Button value="random">隨機</Radio.Button>
                  <Radio.Button value="en_to_zh">英 → 中</Radio.Button>
                  <Radio.Button value="zh_to_en">中 → 英</Radio.Button>
                </Radio.Group>
              </Form.Item>
            )}

            <Form.Item label="題目來源">
              <Radio.Group
                value={config.rangeType}
                onChange={(e) => setConfig({ ...config, rangeType: e.target.value })}
              >
                <Radio.Button value="all">全部</Radio.Button>
                <Radio.Button value="starred">星標</Radio.Button>
                <Radio.Button value="collection">收藏夾</Radio.Button>
                <Radio.Button value="date_range">日期區間</Radio.Button>
              </Radio.Group>
            </Form.Item>

            {config.rangeType === "collection" && (
              <Form.Item label="選收藏夾">
                <Select
                  value={config.collectionId ?? undefined}
                  onChange={(v) => setConfig({ ...config, collectionId: v })}
                  placeholder="請選擇"
                  options={collections.map((c) => ({ label: `${c.name} (${c.item_count})`, value: c.id }))}
                />
              </Form.Item>
            )}

            {config.rangeType === "date_range" && (
              <Form.Item label="日期區間">
                <DatePicker.RangePicker
                  value={config.dateRange ? [dayjs(config.dateRange[0]), dayjs(config.dateRange[1])] : null}
                  onChange={(dates: [Dayjs | null, Dayjs | null] | null) => {
                    if (dates && dates[0] && dates[1]) {
                      setConfig({ ...config, dateRange: [dates[0].format("YYYY-MM-DD"), dates[1].format("YYYY-MM-DD")] });
                    } else {
                      setConfig({ ...config, dateRange: null });
                    }
                  }}
                />
              </Form.Item>
            )}

            <Form.Item label="題數">
              <Space>
                {[5, 10, 20, 30].map((n) => (
                  <Button
                    key={n}
                    type={config.count === n ? "primary" : "default"}
                    onClick={() => setConfig({ ...config, count: n })}
                  >
                    {n}
                  </Button>
                ))}
                <InputNumber
                  min={1}
                  max={200}
                  value={config.count}
                  onChange={(v) => v && setConfig({ ...config, count: v })}
                  style={{ width: 80 }}
                />
              </Space>
            </Form.Item>

            <Form.Item label="評分方式">
              <Radio.Group
                value={config.gradingMode}
                onChange={(e) => setConfig({ ...config, gradingMode: e.target.value })}
              >
                <Radio.Button value="self">自評</Radio.Button>
                <Radio.Button value="llm">AI 評分</Radio.Button>
              </Radio.Group>
              <div style={{ marginTop: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {config.gradingMode === "self"
                    ? "看完答案後自己選 ⭕❌🤔"
                    : "AI 會比對你的答案和標準答案，給出評分與簡短回饋"}
                </Text>
              </div>
            </Form.Item>

            <Button type="primary" size="large" onClick={startQuiz} loading={loadingQuestions} block>
              開始測驗
            </Button>
          </Form>
        </Card>
      </div>
    );
  }

  if (mode === "active" && currentQuestion) {
    const isCorrection = currentQuestion.item_type === "correction";
    const directionHint = currentQuestion.direction === "en_to_zh" ? "（英 → 中）"
      : currentQuestion.direction === "zh_to_en" ? "（中 → 英）" : "";

    return (
      <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
        <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }}>
          <Text type="secondary">
            {ITEM_TYPE_LABEL[currentQuestion.item_type]} {directionHint}
          </Text>
          <Text type="secondary">{index + 1} / {questions.length}</Text>
        </Space>
        <Progress percent={Math.round(((index) / questions.length) * 100)} showInfo={false} style={{ marginBottom: 24 }} />

        <Card>
          <div style={{ marginBottom: 16 }}>
            <Tag color="default">{currentQuestion.note_date}</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>{currentQuestion.note_title}</Text>
          </div>
          <Paragraph style={{ fontSize: 18, marginBottom: 16, padding: 16, background: "#fafafa", borderRadius: 6 }}>
            {currentQuestion.prompt}
          </Paragraph>

          <Input.TextArea
            value={userAnswer}
            onChange={(e) => setUserAnswer(e.target.value)}
            placeholder={isCorrection ? "把更正後的句子寫在這裡…" : "寫下你的翻譯…"}
            autoSize={{ minRows: 2, maxRows: 6 }}
            disabled={revealed !== null}
            style={{ fontSize: 16 }}
          />

          {/* Buttons */}
          {!revealed && config.gradingMode === "self" && (
            <Button type="primary" size="large" onClick={revealForSelf} style={{ marginTop: 16 }} block>
              看答案
            </Button>
          )}
          {!revealed && config.gradingMode === "llm" && (
            <Button type="primary" size="large" loading={grading} onClick={submitForLLM} style={{ marginTop: 16 }} block>
              提交給 AI 評分
            </Button>
          )}

          {/* Revealed area */}
          {revealed && (
            <div style={{ marginTop: 24 }}>
              {isCorrection ? (
                <DiffCompare left={userAnswer} right={revealed.expected} />
              ) : (
                <Space direction="vertical" style={{ width: "100%" }}>
                  <Alert
                    message={<><Tag color="red">你寫的</Tag>{userAnswer || <Text type="secondary">（空白）</Text>}</>}
                    type="error"
                  />
                  <Alert
                    message={<><Tag color="green">標準答案</Tag>{revealed.expected}</>}
                    type="success"
                  />
                </Space>
              )}

              {revealed.feedback && (
                <Alert
                  style={{ marginTop: 12 }}
                  type={revealed.result === "correct" ? "success" : revealed.result === "wrong" ? "error" : "warning"}
                  message={<Space><Tag color={RESULT_COLOR[revealed.result]}>{RESULT_LABEL[revealed.result]}</Tag>AI 回饋</Space>}
                  description={revealed.feedback}
                />
              )}

              {/* Self-grading buttons */}
              {config.gradingMode === "self" && !revealed.feedback && (
                <Space style={{ marginTop: 16, width: "100%", justifyContent: "center" }} size="large">
                  <Button danger size="large" icon={<CloseOutlined />} loading={grading} onClick={() => submitSelfGrade("wrong")}>答錯</Button>
                  <Button size="large" icon={<QuestionCircleOutlined />} loading={grading} onClick={() => submitSelfGrade("unsure")}>不確定</Button>
                  <Button type="primary" size="large" icon={<CheckOutlined />} loading={grading} onClick={() => submitSelfGrade("correct")}>答對</Button>
                </Space>
              )}

              {/* LLM mode: just next */}
              {config.gradingMode === "llm" && (
                <Button type="primary" size="large" onClick={advanceAfterLLM} style={{ marginTop: 16 }} block>
                  下一題
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (mode === "summary") {
    const correct = answers.filter((a) => a.result === "correct").length;
    const wrong = answers.filter((a) => a.result === "wrong").length;
    const unsure = answers.filter((a) => a.result === "unsure").length;
    const total = answers.length;
    const wrongAndUnsure = answers.filter((a) => a.result !== "correct");

    return (
      <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
        <Title level={2}>測驗結果</Title>
        <Card style={{ marginBottom: 16 }}>
          <Space size="large" style={{ width: "100%", justifyContent: "space-around" }}>
            <Statistic title="總題數" value={total} />
            <Statistic title="答對" value={correct} valueStyle={{ color: "#3f8600" }} />
            <Statistic title="答錯" value={wrong} valueStyle={{ color: "#cf1322" }} />
            <Statistic title="不確定" value={unsure} valueStyle={{ color: "#d4b106" }} />
            <Statistic title="正確率" value={total ? Math.round((correct / total) * 100) : 0} suffix="%" />
          </Space>
        </Card>

        <Card title={`需要再加強 (${wrongAndUnsure.length})`} style={{ marginBottom: 16 }}>
          {wrongAndUnsure.length === 0 ? (
            <Empty description="全部答對！" />
          ) : (
            <Space direction="vertical" style={{ width: "100%" }} size="middle">
              {wrongAndUnsure.map((a, i) => (
                <Card key={i} size="small" type="inner" title={
                  <Space>
                    <Tag color={RESULT_COLOR[a.result]}>{RESULT_LABEL[a.result]}</Tag>
                    <Text type="secondary" style={{ fontSize: 12 }}>{a.question.note_date}</Text>
                  </Space>
                }>
                  <Paragraph style={{ marginBottom: 8 }}>
                    <Text type="secondary">題目：</Text>{a.question.prompt}
                  </Paragraph>
                  {a.question.item_type === "correction" ? (
                    <DiffCompare left={a.user_answer || "（空）"} right={a.expected} />
                  ) : (
                    <>
                      <Paragraph style={{ marginBottom: 4 }}>
                        <Tag color="red">你寫的</Tag>{a.user_answer || <Text type="secondary">（空）</Text>}
                      </Paragraph>
                      <Paragraph style={{ marginBottom: 0 }}>
                        <Tag color="green">標準</Tag>{a.expected}
                      </Paragraph>
                    </>
                  )}
                  {a.feedback && (
                    <Alert style={{ marginTop: 8 }} type="warning" message={a.feedback} showIcon />
                  )}
                </Card>
              ))}
            </Space>
          )}
        </Card>

        <Space>
          <Button type="primary" icon={<RedoOutlined />} onClick={restart} size="large">再來一場</Button>
        </Space>
      </div>
    );
  }

  return (
    <div style={{ textAlign: "center", marginTop: 100 }}>
      <Spin />
    </div>
  );
}
