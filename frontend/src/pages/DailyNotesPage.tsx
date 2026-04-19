import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  Collapse,
  Empty,
  Input,
  List,
  message,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Tag,
  Typography,
  Upload,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  BookOutlined,
  DeleteOutlined,
  InboxOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import type { UploadProps } from "antd/es/upload";
import {
  addVocabToWordbook,
  deleteDailyNote,
  getDailyNote,
  listDailyNotes,
  listWordGroups,
  uploadDailyNote,
  type DailyCorrection,
  type DailyMemo,
  type DailyNote,
  type DailyNoteSummary,
  type DailyPhrase,
  type DailyVocab,
  type WordGroupSummary,
} from "../api";

const { Title, Text, Paragraph } = Typography;
const { Dragger } = Upload;

// ---------- Word-level diff (LCS) ----------

type DiffToken = { type: "equal" | "added" | "removed"; text: string };

function tokenize(s: string): string[] {
  // Split on word boundaries but keep punctuation/spaces as separate tokens
  return s.match(/\w+|\s+|[^\w\s]+/g) ?? [];
}

function diffTokens(a: string[], b: string[]): DiffToken[] {
  // LCS DP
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
    if (a[i] === b[j]) {
      out.push({ type: "equal", text: a[i] });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "removed", text: a[i] });
      i++;
    } else {
      out.push({ type: "added", text: b[j] });
      j++;
    }
  }
  while (i < m) { out.push({ type: "removed", text: a[i++] }); }
  while (j < n) { out.push({ type: "added", text: b[j++] }); }
  return out;
}

function DiffLine({
  original,
  corrected,
}: {
  original: string;
  corrected: string;
}) {
  const tokens = useMemo(() => diffTokens(tokenize(original), tokenize(corrected)), [original, corrected]);
  return (
    <div style={{ lineHeight: 1.8 }}>
      <div style={{ marginBottom: 4 }}>
        <Tag color="red">原句</Tag>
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
        <Tag color="green">更正</Tag>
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

// ---------- Sections ----------

function CorrectionsSection({ items }: { items: DailyCorrection[] }) {
  if (!items.length) return <Empty description="無更正紀錄" />;
  return (
    <List
      dataSource={items}
      renderItem={(c, idx) => (
        <List.Item key={c.id} style={{ display: "block", padding: "16px 0" }}>
          <div style={{ marginBottom: 8 }}>
            <Tag>#{idx + 1}</Tag>
          </div>
          <DiffLine original={c.original} corrected={c.corrected} />
          {c.explanation && (
            <Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, paddingLeft: 4 }}>
              💡 {c.explanation}
            </Paragraph>
          )}
        </List.Item>
      )}
    />
  );
}

function VocabsSection({
  items,
  onAddToWordbook,
}: {
  items: DailyVocab[];
  onAddToWordbook: (vocab: DailyVocab) => void;
}) {
  if (!items.length) return <Empty description="無字彙" />;
  return (
    <List
      dataSource={items}
      renderItem={(v) => (
        <List.Item key={v.id} style={{ display: "block", padding: "16px 0" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <Space size="middle" wrap>
              <Text strong style={{ fontSize: 16 }}>{v.word}</Text>
              {v.kk_phonetic && <Text type="secondary" code>{v.kk_phonetic}</Text>}
              {v.chinese && <Text>{v.chinese}</Text>}
            </Space>
            <Button
              size="small"
              icon={<BookOutlined />}
              disabled={v.added_to_wordbook}
              onClick={() => onAddToWordbook(v)}
            >
              {v.added_to_wordbook ? "已加入單字庫" : "加入單字庫"}
            </Button>
          </div>
          <div style={{ marginTop: 8, paddingLeft: 8 }}>
            {v.example && (
              <Paragraph style={{ marginBottom: 4 }}>
                <Text type="secondary">例句：</Text>{v.example}
              </Paragraph>
            )}
            {v.mnemonic_sentence && (
              <Paragraph style={{ marginBottom: 4 }}>
                <Text type="secondary">諧音：</Text>{v.mnemonic_sentence}
              </Paragraph>
            )}
            {v.mnemonic_story && (
              <Paragraph type="secondary" style={{ marginBottom: 0 }}>
                {v.mnemonic_story}
              </Paragraph>
            )}
          </div>
        </List.Item>
      )}
    />
  );
}

function PhrasesSection({ items }: { items: DailyPhrase[] }) {
  if (!items.length) return <Empty description="無常見語句" />;
  return (
    <List
      dataSource={items}
      renderItem={(p, idx) => (
        <List.Item key={p.id}>
          <div style={{ width: "100%" }}>
            <Text strong>{idx + 1}. {p.phrase}</Text>
            {p.chinese && (
              <div style={{ paddingLeft: 20, marginTop: 4 }}>
                <Text type="secondary">{p.chinese}</Text>
              </div>
            )}
          </div>
        </List.Item>
      )}
    />
  );
}

function MemosSection({ items }: { items: DailyMemo[] }) {
  if (!items.length) return <Empty description="無記錄事項" />;
  return (
    <List
      dataSource={items}
      renderItem={(m, idx) => (
        <List.Item key={m.id}>
          <Text>{idx + 1}. {m.content}</Text>
        </List.Item>
      )}
    />
  );
}

// ---------- Page ----------

type SortKey = "upload_date" | "filename";
type SortDir = "asc" | "desc";
const SORT_STORAGE_KEY = "daily-notes-sort";
const SORT_DIR_STORAGE_KEY = "daily-notes-sort-dir";

export default function DailyNotesPage() {
  const [notes, setNotes] = useState<DailyNoteSummary[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DailyNote | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>(() => {
    const stored = localStorage.getItem(SORT_STORAGE_KEY);
    return stored === "filename" ? "filename" : "upload_date";
  });
  const [sortDir, setSortDir] = useState<SortDir>(() => {
    const stored = localStorage.getItem(SORT_DIR_STORAGE_KEY);
    return stored === "asc" ? "asc" : "desc";
  });

  const sortedNotes = useMemo(() => {
    const copy = [...notes];
    const cmp = sortBy === "filename"
      ? (a: DailyNoteSummary, b: DailyNoteSummary) => a.filename.localeCompare(b.filename)
      : (a: DailyNoteSummary, b: DailyNoteSummary) => a.created_at.localeCompare(b.created_at);
    copy.sort((a, b) => (sortDir === "asc" ? cmp(a, b) : -cmp(a, b)));
    return copy;
  }, [notes, sortBy, sortDir]);

  const handleSortChange = (value: SortKey) => {
    if (value === sortBy) {
      // Same key clicked again — flip direction
      const nextDir: SortDir = sortDir === "desc" ? "asc" : "desc";
      setSortDir(nextDir);
      localStorage.setItem(SORT_DIR_STORAGE_KEY, nextDir);
    } else {
      // Switching key — reset to default desc
      setSortBy(value);
      setSortDir("desc");
      localStorage.setItem(SORT_STORAGE_KEY, value);
      localStorage.setItem(SORT_DIR_STORAGE_KEY, "desc");
    }
  };

  // Add-to-wordbook modal
  const [vocabForModal, setVocabForModal] = useState<DailyVocab | null>(null);
  const [groups, setGroups] = useState<WordGroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [newGroupTitle, setNewGroupTitle] = useState("");
  const fetchNotes = async (opts?: { selectId?: string }) => {
    setListLoading(true);
    try {
      const data = await listDailyNotes();
      setNotes(data);
      if (opts?.selectId) setSelectedId(opts.selectId);
      else if (!selectedId && data.length) setSelectedId(data[0].id);
    } catch {
      message.error("載入筆記清單失敗");
    } finally {
      setListLoading(false);
    }
  };

  const fetchDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const data = await getDailyNote(id);
      setDetail(data);
    } catch {
      message.error("載入筆記詳情失敗");
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    fetchNotes();
  }, []);

  useEffect(() => {
    if (selectedId) fetchDetail(selectedId);
    else setDetail(null);
  }, [selectedId]);

  const doUpload = async (file: File, overwrite = false) => {
    setUploading(true);
    try {
      const note = await uploadDailyNote(file, { overwrite });
      message.success(`已匯入 ${note.note_date}`);
      await fetchNotes({ selectId: note.id });
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      if (e?.response?.status === 409 && detail?.existing_id) {
        Modal.confirm({
          title: "該日期已有筆記",
          content: "是否覆蓋原有內容？",
          okText: "覆蓋",
          okType: "danger",
          cancelText: "取消",
          onOk: () => doUpload(file, true),
        });
      } else {
        message.error(`上傳失敗：${typeof detail === "string" ? detail : e.message}`);
      }
    } finally {
      setUploading(false);
    }
  };

  const uploadProps: UploadProps = {
    accept: ".tsv",
    multiple: false,
    showUploadList: false,
    beforeUpload: (file) => {
      doUpload(file);
      return Upload.LIST_IGNORE;
    },
  };

  const handleDelete = async () => {
    if (!detail) return;
    await deleteDailyNote(detail.id);
    message.success("已刪除");
    setSelectedId(null);
    setDetail(null);
    fetchNotes();
  };

  const openAddToWordbookModal = async (vocab: DailyVocab) => {
    setVocabForModal(vocab);
    setSelectedGroupId(null);
    setNewGroupTitle("");
    try {
      const list = await listWordGroups();
      setGroups(list);
    } catch {
      setGroups([]);
    }
  };

  const confirmAddToWordbook = async () => {
    if (!vocabForModal || !detail) return;
    try {
      if (selectedGroupId) {
        await addVocabToWordbook(vocabForModal.id, { word_group_id: selectedGroupId });
      } else {
        const title = newGroupTitle.trim() || `每日字彙 ${detail.note_date}`;
        await addVocabToWordbook(vocabForModal.id, {
          new_group_title: title,
          new_group_saved_date: detail.note_date,
        });
      }
      message.success("已加入單字庫");
      setVocabForModal(null);
      fetchDetail(detail.id);
    } catch (e: any) {
      message.error("加入失敗：" + (e?.response?.data?.detail || e.message));
    }
  };

  return (
    <div style={{ display: "flex", height: "calc(100vh - 64px)" }}>
      {/* Left: date sidebar */}
      <div style={{ width: 280, borderRight: "1px solid #f0f0f0", display: "flex", flexDirection: "column", background: "#fff" }}>
        <div style={{ padding: 16, borderBottom: "1px solid #f0f0f0" }}>
          <Dragger {...uploadProps} disabled={uploading} style={{ padding: 0 }}>
            <p style={{ margin: 0 }}>
              <InboxOutlined style={{ fontSize: 24 }} />
            </p>
            <p style={{ margin: "8px 0 0", fontSize: 13 }}>
              {uploading ? "上傳中…" : "拖拉或點擊上傳 .tsv"}
            </p>
          </Dragger>
        </div>
        <div style={{ padding: "8px 12px", borderBottom: "1px solid #f0f0f0", display: "flex", gap: 4 }}>
          {(["upload_date", "filename"] as const).map((key) => {
            const active = sortBy === key;
            const label = key === "upload_date" ? "上傳日期" : "檔案名稱";
            return (
              <Button
                key={key}
                size="small"
                type={active ? "primary" : "default"}
                onClick={() => handleSortChange(key)}
                style={{ flex: 1 }}
              >
                {label}
                {active && (sortDir === "desc"
                  ? <ArrowDownOutlined style={{ marginLeft: 4, fontSize: 11 }} />
                  : <ArrowUpOutlined style={{ marginLeft: 4, fontSize: 11 }} />)}
              </Button>
            );
          })}
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          <List
            loading={listLoading}
            dataSource={sortedNotes}
            locale={{ emptyText: "尚無筆記" }}
            renderItem={(n) => (
              <List.Item
                key={n.id}
                onClick={() => setSelectedId(n.id)}
                style={{
                  cursor: "pointer",
                  padding: "12px 16px",
                  background: selectedId === n.id ? "#e6f4ff" : "transparent",
                  borderLeft: selectedId === n.id ? "3px solid #1677ff" : "3px solid transparent",
                }}
              >
                <div style={{ width: "100%" }}>
                  <div style={{ fontWeight: 600 }}>{n.note_date}</div>
                  <div style={{ fontSize: 12, color: "#888", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {n.title}
                  </div>
                  <Space size={4} style={{ marginTop: 4 }}>
                    <Tag color="blue">更正 {n.correction_count}</Tag>
                    <Tag color="purple">字彙 {n.vocab_count}</Tag>
                  </Space>
                </div>
              </List.Item>
            )}
          />
        </div>
      </div>

      {/* Right: content */}
      <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
        {!detail && !detailLoading && (
          <Empty description="選擇左側的日期以查看筆記，或上傳新的 .tsv" style={{ marginTop: 100 }} />
        )}
        {detailLoading && <Spin style={{ marginTop: 100, display: "block", textAlign: "center" }} />}
        {detail && (
          <div style={{ maxWidth: 900, margin: "0 auto" }}>
            <Card
              style={{ marginBottom: 16 }}
              title={
                <Space direction="vertical" size={0}>
                  <Title level={3} style={{ margin: 0 }}>{detail.note_date}</Title>
                  <Text type="secondary">{detail.title}</Text>
                </Space>
              }
              extra={
                <Popconfirm title="確認刪除？" okText="刪除" okType="danger" cancelText="取消" onConfirm={handleDelete}>
                  <Button danger icon={<DeleteOutlined />}>刪除</Button>
                </Popconfirm>
              }
            >
              <Space size="large">
                <Text type="secondary">原始檔：{detail.filename}</Text>
              </Space>
            </Card>

            <Collapse
              defaultActiveKey={["p1", "p2", "p3", "p4"]}
              items={[
                {
                  key: "p1",
                  label: <Text strong>Part 1 · 用法更正 ({detail.corrections.length})</Text>,
                  children: <CorrectionsSection items={detail.corrections} />,
                },
                {
                  key: "p2",
                  label: <Text strong>Part 2 · 字彙整理 ({detail.vocabs.length})</Text>,
                  children: <VocabsSection items={detail.vocabs} onAddToWordbook={openAddToWordbookModal} />,
                },
                {
                  key: "p3",
                  label: <Text strong>Part 3 · 常見語句 ({detail.phrases.length})</Text>,
                  children: <PhrasesSection items={detail.phrases} />,
                },
                {
                  key: "p4",
                  label: <Text strong>Part 4 · 記下來的事項 ({detail.memos.length})</Text>,
                  children: <MemosSection items={detail.memos} />,
                },
              ]}
            />
          </div>
        )}
      </div>

      {/* Add-to-wordbook modal */}
      <Modal
        title={`加入單字庫：${vocabForModal?.word ?? ""}`}
        open={vocabForModal !== null}
        onCancel={() => setVocabForModal(null)}
        onOk={confirmAddToWordbook}
        okText="加入"
        cancelText="取消"
      >
        <Space direction="vertical" style={{ width: "100%" }}>
          <Text>選一個現有單字群組：</Text>
          <List
            size="small"
            bordered
            style={{ maxHeight: 240, overflowY: "auto" }}
            dataSource={groups}
            locale={{ emptyText: "尚無單字群組" }}
            renderItem={(g) => (
              <List.Item
                onClick={() => setSelectedGroupId(g.id)}
                style={{
                  cursor: "pointer",
                  background: selectedGroupId === g.id ? "#e6f4ff" : "transparent",
                }}
              >
                <span>{g.title}（{g.saved_date}，{g.word_count} 字）</span>
              </List.Item>
            )}
          />
          <Text>或建立新群組：</Text>
          <Input
            placeholder={`預設：每日字彙 ${detail?.note_date ?? ""}`}
            prefix={<PlusOutlined />}
            value={newGroupTitle}
            onChange={(e) => { setNewGroupTitle(e.target.value); setSelectedGroupId(null); }}
          />
        </Space>
      </Modal>
    </div>
  );
}
