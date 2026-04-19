import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Calendar,
  Card,
  Checkbox,
  Collapse,
  DatePicker,
  Empty,
  Input,
  List,
  message,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  BookOutlined,
  CalendarOutlined,
  CloseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExperimentOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import QuizPage from "./QuizPage";
import { downloadBlob } from "../utils/download";
import dayjs, { type Dayjs } from "dayjs";
import type { UploadProps } from "antd/es/upload";
import {
  addItemToCollection,
  addVocabToWordbook,
  createCollection,
  exportDailyNotes,
  deleteCollection,
  deleteDailyNote,
  getDailyNote,
  listCollectionItems,
  listCollections,
  listDailyNotes,
  listItemsByType,
  listWordGroups,
  removeItemFromCollection,
  toggleItemStar,
  updateCollection,
  uploadDailyNote,
  type Collection,
  type CorrectionWithContext,
  type DailyCorrection,
  type DailyItemType,
  type DailyMemo,
  type DailyNote,
  type DailyNoteSummary,
  type DailyPhrase,
  type DailyVocab,
  type MemoWithContext,
  type PhraseWithContext,
  type VocabWithContext,
  type WordGroupSummary,
} from "../api";

const { Title, Text, Paragraph } = Typography;
const { Dragger } = Upload;

// ---------- Word-level diff (LCS) ----------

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

function DiffLine({ original, corrected }: { original: string; corrected: string }) {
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

// ---------- Star button ----------

function StarButton({
  starred,
  onClick,
}: {
  starred: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="text"
      size="small"
      icon={starred ? <StarFilled style={{ color: "#faad14" }} /> : <StarOutlined />}
      onClick={onClick}
    />
  );
}

function CollectionActionButtons({
  onAdd,
  onRemove,
}: {
  onAdd?: () => void;
  onRemove?: () => void;
}) {
  return (
    <>
      {onAdd && (
        <Tooltip title="加入收藏夾">
          <Button type="text" size="small" icon={<FolderAddOutlined />} onClick={onAdd} />
        </Tooltip>
      )}
      {onRemove && (
        <Tooltip title="從收藏夾移除">
          <Button type="text" size="small" danger icon={<CloseOutlined />} onClick={onRemove} />
        </Tooltip>
      )}
    </>
  );
}

function NoteContextTag({ date, title, onClick }: { date: string; title: string; onClick?: () => void }) {
  return (
    <Tag
      color="default"
      style={{ cursor: onClick ? "pointer" : "default", marginRight: 0 }}
      onClick={onClick}
    >
      {date} · {title}
    </Tag>
  );
}

// ---------- Section renderers (used by both by-date and by-type views) ----------

function CorrectionRow({
  item,
  index,
  context,
  onStar,
  onJumpToDate,
  onAddToCollection,
  onRemoveFromCollection,
}: {
  item: DailyCorrection;
  index?: number;
  context?: { note_date: string; note_title: string; note_id: string };
  onStar: (id: string, starred: boolean) => void;
  onJumpToDate?: (noteId: string) => void;
  onAddToCollection?: (item: DailyCorrection) => void;
  onRemoveFromCollection?: (item: DailyCorrection) => void;
}) {
  return (
    <List.Item key={item.id} style={{ display: "block", padding: "16px 0" }}>
      <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
        {context ? (
          <NoteContextTag date={context.note_date} title={context.note_title} onClick={onJumpToDate ? () => onJumpToDate(context.note_id) : undefined} />
        ) : (
          <Tag>#{(index ?? 0) + 1}</Tag>
        )}
        <StarButton starred={item.is_starred} onClick={() => onStar(item.id, !item.is_starred)} />
        <CollectionActionButtons
          onAdd={onAddToCollection ? () => onAddToCollection(item) : undefined}
          onRemove={onRemoveFromCollection ? () => onRemoveFromCollection(item) : undefined}
        />
      </div>
      <DiffLine original={item.original} corrected={item.corrected} />
      {item.explanation && (
        <Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, paddingLeft: 4 }}>
          💡 {item.explanation}
        </Paragraph>
      )}
    </List.Item>
  );
}

function VocabRow({
  item,
  context,
  onStar,
  onAddToWordbook,
  onJumpToDate,
  onAddToCollection,
  onRemoveFromCollection,
}: {
  item: DailyVocab;
  context?: { note_date: string; note_title: string; note_id: string };
  onStar: (id: string, starred: boolean) => void;
  onAddToWordbook: (vocab: DailyVocab) => void;
  onJumpToDate?: (noteId: string) => void;
  onAddToCollection?: (item: DailyVocab) => void;
  onRemoveFromCollection?: (item: DailyVocab) => void;
}) {
  return (
    <List.Item key={item.id} style={{ display: "block", padding: "16px 0" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <Space size="middle" wrap>
          {context && <NoteContextTag date={context.note_date} title={context.note_title} onClick={onJumpToDate ? () => onJumpToDate(context.note_id) : undefined} />}
          <StarButton starred={item.is_starred} onClick={() => onStar(item.id, !item.is_starred)} />
          <CollectionActionButtons
            onAdd={onAddToCollection ? () => onAddToCollection(item) : undefined}
            onRemove={onRemoveFromCollection ? () => onRemoveFromCollection(item) : undefined}
          />
          <Text strong style={{ fontSize: 16 }}>{item.word}</Text>
          {item.kk_phonetic && <Text type="secondary" code>{item.kk_phonetic}</Text>}
          {item.chinese && <Text>{item.chinese}</Text>}
        </Space>
        <Button
          size="small"
          icon={<BookOutlined />}
          disabled={item.added_to_wordbook}
          onClick={() => onAddToWordbook(item)}
        >
          {item.added_to_wordbook ? "已加入單字庫" : "加入單字庫"}
        </Button>
      </div>
      <div style={{ marginTop: 8, paddingLeft: 8 }}>
        {item.example && <Paragraph style={{ marginBottom: 4 }}><Text type="secondary">例句：</Text>{item.example}</Paragraph>}
        {item.mnemonic_sentence && <Paragraph style={{ marginBottom: 4 }}><Text type="secondary">諧音：</Text>{item.mnemonic_sentence}</Paragraph>}
        {item.mnemonic_story && <Paragraph type="secondary" style={{ marginBottom: 0 }}>{item.mnemonic_story}</Paragraph>}
      </div>
    </List.Item>
  );
}

function PhraseRow({
  item,
  index,
  context,
  onStar,
  onJumpToDate,
  onAddToCollection,
  onRemoveFromCollection,
}: {
  item: DailyPhrase;
  index?: number;
  context?: { note_date: string; note_title: string; note_id: string };
  onStar: (id: string, starred: boolean) => void;
  onJumpToDate?: (noteId: string) => void;
  onAddToCollection?: (item: DailyPhrase) => void;
  onRemoveFromCollection?: (item: DailyPhrase) => void;
}) {
  return (
    <List.Item key={item.id}>
      <div style={{ width: "100%" }}>
        <Space size={8} wrap style={{ marginBottom: 4 }}>
          {context ? (
            <NoteContextTag date={context.note_date} title={context.note_title} onClick={onJumpToDate ? () => onJumpToDate(context.note_id) : undefined} />
          ) : (
            <Text type="secondary">{(index ?? 0) + 1}.</Text>
          )}
          <StarButton starred={item.is_starred} onClick={() => onStar(item.id, !item.is_starred)} />
          <CollectionActionButtons
            onAdd={onAddToCollection ? () => onAddToCollection(item) : undefined}
            onRemove={onRemoveFromCollection ? () => onRemoveFromCollection(item) : undefined}
          />
          <Text strong>{item.phrase}</Text>
        </Space>
        {item.chinese && (
          <div style={{ paddingLeft: 20, marginTop: 4 }}>
            <Text type="secondary">{item.chinese}</Text>
          </div>
        )}
      </div>
    </List.Item>
  );
}

function MemoRow({
  item,
  index,
  context,
  onStar,
  onJumpToDate,
  onAddToCollection,
  onRemoveFromCollection,
}: {
  item: DailyMemo;
  index?: number;
  context?: { note_date: string; note_title: string; note_id: string };
  onStar: (id: string, starred: boolean) => void;
  onJumpToDate?: (noteId: string) => void;
  onAddToCollection?: (item: DailyMemo) => void;
  onRemoveFromCollection?: (item: DailyMemo) => void;
}) {
  return (
    <List.Item key={item.id}>
      <Space size={8} wrap style={{ width: "100%" }}>
        {context ? (
          <NoteContextTag date={context.note_date} title={context.note_title} onClick={onJumpToDate ? () => onJumpToDate(context.note_id) : undefined} />
        ) : (
          <Text type="secondary">{(index ?? 0) + 1}.</Text>
        )}
        <StarButton starred={item.is_starred} onClick={() => onStar(item.id, !item.is_starred)} />
        <CollectionActionButtons
          onAdd={onAddToCollection ? () => onAddToCollection(item) : undefined}
          onRemove={onRemoveFromCollection ? () => onRemoveFromCollection(item) : undefined}
        />
        <Text>{item.content}</Text>
      </Space>
    </List.Item>
  );
}

// ---------- Page ----------

type ViewMode = "by-date" | "by-type" | "starred" | "collection" | "calendar" | "quiz";
type SortKey = "upload_date" | "filename";
type SortDir = "asc" | "desc";

const SORT_STORAGE_KEY = "daily-notes-sort";
const SORT_DIR_STORAGE_KEY = "daily-notes-sort-dir";
const VIEW_MODE_STORAGE_KEY = "daily-notes-view-mode";

const TYPE_LABEL: Record<DailyItemType, string> = {
  correction: "Part 1 · 用法更正",
  vocab: "Part 2 · 字彙整理",
  phrase: "Part 3 · 常見語句",
  memo: "Part 4 · 記下來的事項",
};

export default function DailyNotesPage() {
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const stored = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (stored === "by-type" || stored === "starred" || stored === "collection" || stored === "calendar" || stored === "quiz") return stored;
    return "by-date";
  });
  const [activeType, setActiveType] = useState<DailyItemType>("correction");

  // by-date state
  const [notes, setNotes] = useState<DailyNoteSummary[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DailyNote | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>(() => (localStorage.getItem(SORT_STORAGE_KEY) === "filename" ? "filename" : "upload_date"));
  const [sortDir, setSortDir] = useState<SortDir>(() => (localStorage.getItem(SORT_DIR_STORAGE_KEY) === "asc" ? "asc" : "desc"));

  // cross-day items cache (by-type / starred / collection share the same render shape)
  const [crossLoading, setCrossLoading] = useState(false);
  const [crossCorrections, setCrossCorrections] = useState<CorrectionWithContext[]>([]);
  const [crossVocabs, setCrossVocabs] = useState<VocabWithContext[]>([]);
  const [crossPhrases, setCrossPhrases] = useState<PhraseWithContext[]>([]);
  const [crossMemos, setCrossMemos] = useState<MemoWithContext[]>([]);

  // search/date filters (apply to by-type, starred, collection views)
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState(""); // debounced
  const [dateRange, setDateRange] = useState<[string, string] | null>(null);

  // collections
  const [collections, setCollections] = useState<Collection[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // add-to-collection modal (item to be added)
  const [collectionTargetItem, setCollectionTargetItem] = useState<{ type: DailyItemType; id: string; label: string } | null>(null);
  const [collectionModalNewName, setCollectionModalNewName] = useState("");

  // Export modal
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<"csv" | "pdf">("pdf");
  const [exportRangeType, setExportRangeType] = useState<"all" | "date_range" | "single_date" | "collection" | "starred">("all");
  const [exportDateRange, setExportDateRange] = useState<[string, string] | null>(null);
  const [exportSingleDate, setExportSingleDate] = useState<string | null>(null);
  const [exportCollectionId, setExportCollectionId] = useState<string | null>(null);
  const [exportParts, setExportParts] = useState<DailyItemType[]>(["correction", "vocab", "phrase", "memo"]);
  const [exportGroupBy, setExportGroupBy] = useState<"date" | "type">("date");

  // add-to-wordbook modal
  const [vocabForModal, setVocabForModal] = useState<DailyVocab | null>(null);
  const [groups, setGroups] = useState<WordGroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [newGroupTitle, setNewGroupTitle] = useState("");

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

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
      const nextDir: SortDir = sortDir === "desc" ? "asc" : "desc";
      setSortDir(nextDir);
      localStorage.setItem(SORT_DIR_STORAGE_KEY, nextDir);
    } else {
      setSortBy(value);
      setSortDir("desc");
      localStorage.setItem(SORT_STORAGE_KEY, value);
      localStorage.setItem(SORT_DIR_STORAGE_KEY, "desc");
    }
  };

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
      setDetail(await getDailyNote(id));
    } catch {
      message.error("載入筆記詳情失敗");
    } finally {
      setDetailLoading(false);
    }
  };

  const fetchCross = async (
    type: DailyItemType,
    opts: { starredOnly?: boolean; q?: string; date_from?: string; date_to?: string } = {},
  ) => {
    setCrossLoading(true);
    try {
      if (type === "correction") setCrossCorrections(await listItemsByType("correction", opts));
      else if (type === "vocab") setCrossVocabs(await listItemsByType("vocab", opts));
      else if (type === "phrase") setCrossPhrases(await listItemsByType("phrase", opts));
      else setCrossMemos(await listItemsByType("memo", opts));
    } catch {
      message.error("載入失敗");
    } finally {
      setCrossLoading(false);
    }
  };

  const fetchCollectionItems = async (collectionId: string, type: DailyItemType, q?: string) => {
    setCrossLoading(true);
    try {
      if (type === "correction") setCrossCorrections(await listCollectionItems(collectionId, "correction", q));
      else if (type === "vocab") setCrossVocabs(await listCollectionItems(collectionId, "vocab", q));
      else if (type === "phrase") setCrossPhrases(await listCollectionItems(collectionId, "phrase", q));
      else setCrossMemos(await listCollectionItems(collectionId, "memo", q));
    } catch {
      message.error("載入收藏夾項目失敗");
    } finally {
      setCrossLoading(false);
    }
  };

  const fetchCollections = async () => {
    try {
      const list = await listCollections();
      setCollections(list);
      if (!activeCollectionId && list.length) setActiveCollectionId(list[0].id);
    } catch {
      message.error("載入收藏夾失敗");
    }
  };

  useEffect(() => { fetchNotes(); }, []);
  useEffect(() => { fetchCollections(); }, []);

  useEffect(() => {
    if (viewMode === "by-date" && selectedId) fetchDetail(selectedId);
  }, [viewMode, selectedId]);

  useEffect(() => {
    if (viewMode === "by-type" || viewMode === "starred") {
      fetchCross(activeType, {
        starredOnly: viewMode === "starred",
        q: searchQuery,
        date_from: dateRange?.[0],
        date_to: dateRange?.[1],
      });
    } else if (viewMode === "collection" && activeCollectionId) {
      fetchCollectionItems(activeCollectionId, activeType, searchQuery);
    }
  }, [viewMode, activeType, searchQuery, dateRange, activeCollectionId]);

  // --- Star toggle (works in any view) ---

  const handleStar = async (type: DailyItemType, id: string, isStarred: boolean) => {
    // Optimistic update across both detail view and cross caches
    const apply = (target: { id: string; is_starred: boolean }[]) =>
      target.map((x) => (x.id === id ? { ...x, is_starred: isStarred } : x));

    if (detail) {
      const next = { ...detail };
      if (type === "correction") next.corrections = apply(next.corrections) as DailyCorrection[];
      else if (type === "vocab") next.vocabs = apply(next.vocabs) as DailyVocab[];
      else if (type === "phrase") next.phrases = apply(next.phrases) as DailyPhrase[];
      else next.memos = apply(next.memos) as DailyMemo[];
      setDetail(next);
    }
    if (type === "correction") setCrossCorrections((p) => apply(p) as CorrectionWithContext[]);
    if (type === "vocab") setCrossVocabs((p) => apply(p) as VocabWithContext[]);
    if (type === "phrase") setCrossPhrases((p) => apply(p) as PhraseWithContext[]);
    if (type === "memo") setCrossMemos((p) => apply(p) as MemoWithContext[]);

    try {
      await toggleItemStar(type, id, isStarred);
      // In starred view, if we just unstarred something, drop it from the list
      if (viewMode === "starred" && !isStarred) {
        if (type === "correction") setCrossCorrections((p) => p.filter((x) => x.id !== id));
        if (type === "vocab") setCrossVocabs((p) => p.filter((x) => x.id !== id));
        if (type === "phrase") setCrossPhrases((p) => p.filter((x) => x.id !== id));
        if (type === "memo") setCrossMemos((p) => p.filter((x) => x.id !== id));
      }
    } catch {
      message.error("更新星標失敗");
      // Revert
      const revert = (target: { id: string; is_starred: boolean }[]) =>
        target.map((x) => (x.id === id ? { ...x, is_starred: !isStarred } : x));
      if (type === "correction") setCrossCorrections((p) => revert(p) as CorrectionWithContext[]);
      if (type === "vocab") setCrossVocabs((p) => revert(p) as VocabWithContext[]);
      if (type === "phrase") setCrossPhrases((p) => revert(p) as PhraseWithContext[]);
      if (type === "memo") setCrossMemos((p) => revert(p) as MemoWithContext[]);
    }
  };

  // --- Upload ---

  const doUpload = async (file: File, overwrite = false) => {
    setUploading(true);
    try {
      const note = await uploadDailyNote(file, { overwrite });
      message.success(`已匯入 ${note.note_date}`);
      await fetchNotes({ selectId: note.id });
    } catch (e: any) {
      const dt = e?.response?.data?.detail;
      if (e?.response?.status === 409 && dt?.existing_id) {
        Modal.confirm({
          title: "該日期已有筆記",
          content: "是否覆蓋原有內容？",
          okText: "覆蓋",
          okType: "danger",
          cancelText: "取消",
          onOk: () => doUpload(file, true),
        });
      } else {
        message.error(`上傳失敗：${typeof dt === "string" ? dt : e.message}`);
      }
    } finally {
      setUploading(false);
    }
  };

  const uploadProps: UploadProps = {
    accept: ".tsv",
    multiple: false,
    showUploadList: false,
    beforeUpload: (file) => { doUpload(file); return Upload.LIST_IGNORE; },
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
    try { setGroups(await listWordGroups()); } catch { setGroups([]); }
  };

  const confirmAddToWordbook = async () => {
    if (!vocabForModal) return;
    const fallbackDate = detail?.note_date ?? new Date().toISOString().slice(0, 10);
    try {
      if (selectedGroupId) {
        await addVocabToWordbook(vocabForModal.id, { word_group_id: selectedGroupId });
      } else {
        const title = newGroupTitle.trim() || `每日字彙 ${fallbackDate}`;
        await addVocabToWordbook(vocabForModal.id, { new_group_title: title, new_group_saved_date: fallbackDate });
      }
      message.success("已加入單字庫");
      setVocabForModal(null);
      if (detail) fetchDetail(detail.id);
      refetchCurrentView();
    } catch (e: any) {
      message.error("加入失敗：" + (e?.response?.data?.detail || e.message));
    }
  };

  const refetchCurrentView = () => {
    if (viewMode === "by-type" || viewMode === "starred") {
      fetchCross(activeType, {
        starredOnly: viewMode === "starred",
        q: searchQuery,
        date_from: dateRange?.[0],
        date_to: dateRange?.[1],
      });
    } else if (viewMode === "collection" && activeCollectionId) {
      fetchCollectionItems(activeCollectionId, activeType, searchQuery);
    }
  };

  // --- Collection actions ---

  const openAddToCollection = (type: DailyItemType, id: string, label: string) => {
    setCollectionTargetItem({ type, id, label });
    setCollectionModalNewName("");
  };

  const addItemToExistingCollection = async (collectionId: string) => {
    if (!collectionTargetItem) return;
    try {
      await addItemToCollection(collectionId, collectionTargetItem.type, collectionTargetItem.id);
      message.success("已加入收藏夾");
      setCollectionTargetItem(null);
      fetchCollections();
    } catch (e: any) {
      message.error("加入失敗：" + (e?.response?.data?.detail || e.message));
    }
  };

  const createAndAddToCollection = async () => {
    if (!collectionTargetItem) return;
    const name = collectionModalNewName.trim();
    if (!name) {
      message.warning("請輸入收藏夾名稱");
      return;
    }
    try {
      const c = await createCollection(name);
      await addItemToCollection(c.id, collectionTargetItem.type, collectionTargetItem.id);
      message.success(`已建立「${name}」並加入項目`);
      setCollectionTargetItem(null);
      fetchCollections();
    } catch (e: any) {
      message.error("建立失敗：" + (e?.response?.data?.detail || e.message));
    }
  };

  const handleRemoveFromCollection = async (type: DailyItemType, id: string) => {
    if (!activeCollectionId) return;
    // Optimistic removal
    if (type === "correction") setCrossCorrections((p) => p.filter((x) => x.id !== id));
    if (type === "vocab") setCrossVocabs((p) => p.filter((x) => x.id !== id));
    if (type === "phrase") setCrossPhrases((p) => p.filter((x) => x.id !== id));
    if (type === "memo") setCrossMemos((p) => p.filter((x) => x.id !== id));
    try {
      await removeItemFromCollection(activeCollectionId, type, id);
      fetchCollections(); // update item counts
    } catch {
      message.error("移除失敗");
      refetchCurrentView();
    }
  };

  const handleCreateCollection = async () => {
    const name = newCollectionName.trim();
    if (!name) return;
    try {
      const c = await createCollection(name);
      setNewCollectionName("");
      await fetchCollections();
      setActiveCollectionId(c.id);
    } catch {
      message.error("建立失敗");
    }
  };

  const startRename = (c: Collection) => {
    setRenamingId(c.id);
    setRenameValue(c.name);
  };

  const commitRename = async () => {
    if (!renamingId) return;
    const v = renameValue.trim();
    if (!v) { setRenamingId(null); return; }
    try {
      await updateCollection(renamingId, { name: v });
      setRenamingId(null);
      fetchCollections();
    } catch {
      message.error("更新失敗");
    }
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await deleteCollection(id);
      message.success("已刪除收藏夾");
      if (activeCollectionId === id) setActiveCollectionId(null);
      fetchCollections();
    } catch {
      message.error("刪除失敗");
    }
  };

  const handleExport = async () => {
    if (exportParts.length === 0) {
      message.warning("請至少選一個 Part");
      return;
    }
    if (exportRangeType === "single_date" && !exportSingleDate) {
      message.warning("請選擇日期");
      return;
    }
    if (exportRangeType === "date_range" && !exportDateRange) {
      message.warning("請選擇日期區間");
      return;
    }
    if (exportRangeType === "collection" && !exportCollectionId) {
      message.warning("請選擇收藏夾");
      return;
    }
    setExporting(true);
    try {
      const { blob, filename } = await exportDailyNotes({
        format: exportFormat,
        parts: exportParts.join(","),
        range_type: exportRangeType,
        date_from: exportRangeType === "single_date" ? (exportSingleDate ?? undefined)
          : exportRangeType === "date_range" ? (exportDateRange?.[0] ?? undefined) : undefined,
        date_to: exportRangeType === "date_range" ? (exportDateRange?.[1] ?? undefined) : undefined,
        collection_id: exportRangeType === "collection" ? (exportCollectionId ?? undefined) : undefined,
        group_by: exportGroupBy,
      });
      downloadBlob(blob, filename);
      message.success("匯出完成");
      setExportOpen(false);
    } catch (e: any) {
      message.error("匯出失敗：" + (e?.response?.data?.detail || e.message));
    } finally {
      setExporting(false);
    }
  };

  const handleJumpToDate = (noteId: string) => {
    setSelectedId(noteId);
    setViewMode("by-date");
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, "by-date");
  };

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  };

  // --- Renders ---

  const renderByDate = () => (
    <div style={{ display: "flex", height: "100%" }}>
      <div style={{ width: 280, borderRight: "1px solid #f0f0f0", display: "flex", flexDirection: "column", background: "#fff" }}>
        <div style={{ padding: 16, borderBottom: "1px solid #f0f0f0" }}>
          <Dragger {...uploadProps} disabled={uploading} style={{ padding: 0 }}>
            <p style={{ margin: 0 }}><InboxOutlined style={{ fontSize: 24 }} /></p>
            <p style={{ margin: "8px 0 0", fontSize: 13 }}>{uploading ? "上傳中…" : "拖拉或點擊上傳 .tsv"}</p>
          </Dragger>
        </div>
        <div style={{ padding: "8px 12px", borderBottom: "1px solid #f0f0f0", display: "flex", gap: 4 }}>
          {(["upload_date", "filename"] as const).map((key) => {
            const active = sortBy === key;
            const label = key === "upload_date" ? "上傳日期" : "檔案名稱";
            return (
              <Button key={key} size="small" type={active ? "primary" : "default"} onClick={() => handleSortChange(key)} style={{ flex: 1 }}>
                {label}
                {active && (sortDir === "desc" ? <ArrowDownOutlined style={{ marginLeft: 4, fontSize: 11 }} /> : <ArrowUpOutlined style={{ marginLeft: 4, fontSize: 11 }} />)}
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
              <Text type="secondary">原始檔：{detail.filename}</Text>
            </Card>
            <Collapse
              defaultActiveKey={["p1", "p2", "p3", "p4"]}
              items={[
                {
                  key: "p1",
                  label: <Text strong>Part 1 · 用法更正 ({detail.corrections.length})</Text>,
                  children: detail.corrections.length === 0 ? <Empty description="無更正紀錄" /> : (
                    <List dataSource={detail.corrections} renderItem={(c, idx) => (
                      <CorrectionRow
                        item={c} index={idx}
                        onStar={(id, s) => handleStar("correction", id, s)}
                        onAddToCollection={(item) => openAddToCollection("correction", item.id, item.original.slice(0, 30))}
                      />
                    )} />
                  ),
                },
                {
                  key: "p2",
                  label: <Text strong>Part 2 · 字彙整理 ({detail.vocabs.length})</Text>,
                  children: detail.vocabs.length === 0 ? <Empty description="無字彙" /> : (
                    <List dataSource={detail.vocabs} renderItem={(v) => (
                      <VocabRow
                        item={v}
                        onStar={(id, s) => handleStar("vocab", id, s)}
                        onAddToWordbook={openAddToWordbookModal}
                        onAddToCollection={(item) => openAddToCollection("vocab", item.id, item.word)}
                      />
                    )} />
                  ),
                },
                {
                  key: "p3",
                  label: <Text strong>Part 3 · 常見語句 ({detail.phrases.length})</Text>,
                  children: detail.phrases.length === 0 ? <Empty description="無常見語句" /> : (
                    <List dataSource={detail.phrases} renderItem={(p, idx) => (
                      <PhraseRow
                        item={p} index={idx}
                        onStar={(id, s) => handleStar("phrase", id, s)}
                        onAddToCollection={(item) => openAddToCollection("phrase", item.id, item.phrase.slice(0, 30))}
                      />
                    )} />
                  ),
                },
                {
                  key: "p4",
                  label: <Text strong>Part 4 · 記下來的事項 ({detail.memos.length})</Text>,
                  children: detail.memos.length === 0 ? <Empty description="無記錄事項" /> : (
                    <List dataSource={detail.memos} renderItem={(m, idx) => (
                      <MemoRow
                        item={m} index={idx}
                        onStar={(id, s) => handleStar("memo", id, s)}
                        onAddToCollection={(item) => openAddToCollection("memo", item.id, item.content.slice(0, 30))}
                      />
                    )} />
                  ),
                },
              ]}
            />
          </div>
        )}
      </div>
    </div>
  );

  const renderItemList = (mode: "by-type" | "starred" | "collection") => {
    const empty =
      mode === "starred" ? "尚未星標任何項目" :
      mode === "collection" ? "此收藏夾尚無項目" :
      "尚無項目";
    const inCollection = mode === "collection";
    let body: React.ReactNode;
    if (crossLoading) body = <Spin style={{ display: "block", marginTop: 60, textAlign: "center" }} />;
    else if (activeType === "correction") {
      body = crossCorrections.length === 0 ? <Empty description={empty} /> : (
        <List dataSource={crossCorrections} renderItem={(c) => (
          <CorrectionRow
            item={c}
            context={{ note_date: c.note_date, note_title: c.note_title, note_id: c.note_id }}
            onStar={(id, s) => handleStar("correction", id, s)}
            onJumpToDate={handleJumpToDate}
            onAddToCollection={inCollection ? undefined : (item) => openAddToCollection("correction", item.id, item.original.slice(0, 30))}
            onRemoveFromCollection={inCollection ? (item) => handleRemoveFromCollection("correction", item.id) : undefined}
          />
        )} />
      );
    } else if (activeType === "vocab") {
      body = crossVocabs.length === 0 ? <Empty description={empty} /> : (
        <List dataSource={crossVocabs} renderItem={(v) => (
          <VocabRow
            item={v}
            context={{ note_date: v.note_date, note_title: v.note_title, note_id: v.note_id }}
            onStar={(id, s) => handleStar("vocab", id, s)}
            onAddToWordbook={openAddToWordbookModal}
            onJumpToDate={handleJumpToDate}
            onAddToCollection={inCollection ? undefined : (item) => openAddToCollection("vocab", item.id, item.word)}
            onRemoveFromCollection={inCollection ? (item) => handleRemoveFromCollection("vocab", item.id) : undefined}
          />
        )} />
      );
    } else if (activeType === "phrase") {
      body = crossPhrases.length === 0 ? <Empty description={empty} /> : (
        <List dataSource={crossPhrases} renderItem={(p) => (
          <PhraseRow
            item={p}
            context={{ note_date: p.note_date, note_title: p.note_title, note_id: p.note_id }}
            onStar={(id, s) => handleStar("phrase", id, s)}
            onJumpToDate={handleJumpToDate}
            onAddToCollection={inCollection ? undefined : (item) => openAddToCollection("phrase", item.id, item.phrase.slice(0, 30))}
            onRemoveFromCollection={inCollection ? (item) => handleRemoveFromCollection("phrase", item.id) : undefined}
          />
        )} />
      );
    } else {
      body = crossMemos.length === 0 ? <Empty description={empty} /> : (
        <List dataSource={crossMemos} renderItem={(m) => (
          <MemoRow
            item={m}
            context={{ note_date: m.note_date, note_title: m.note_title, note_id: m.note_id }}
            onStar={(id, s) => handleStar("memo", id, s)}
            onJumpToDate={handleJumpToDate}
            onAddToCollection={inCollection ? undefined : (item) => openAddToCollection("memo", item.id, item.content.slice(0, 30))}
            onRemoveFromCollection={inCollection ? (item) => handleRemoveFromCollection("memo", item.id) : undefined}
          />
        )} />
      );
    }

    return (
      <div style={{ maxWidth: 1000, margin: "0 auto" }}>
        <Tabs
          activeKey={activeType}
          onChange={(k) => setActiveType(k as DailyItemType)}
          items={(["correction", "vocab", "phrase", "memo"] as const).map((t) => ({
            key: t,
            label: TYPE_LABEL[t],
          }))}
        />
        <Space style={{ marginBottom: 12, width: "100%" }} wrap>
          <Input
            placeholder="搜尋內容…"
            prefix={<SearchOutlined />}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            allowClear
            style={{ width: 260 }}
          />
          {!inCollection && (
            <DatePicker.RangePicker
              value={dateRange ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null}
              onChange={(dates: [Dayjs | null, Dayjs | null] | null) => {
                if (dates && dates[0] && dates[1]) {
                  setDateRange([dates[0].format("YYYY-MM-DD"), dates[1].format("YYYY-MM-DD")]);
                } else {
                  setDateRange(null);
                }
              }}
            />
          )}
        </Space>
        <Card>{body}</Card>
      </div>
    );
  };

  const renderCrossList = (starredOnly: boolean) => (
    <div style={{ padding: 24, height: "100%", overflowY: "auto" }}>
      {renderItemList(starredOnly ? "starred" : "by-type")}
    </div>
  );

  const renderCalendarView = () => {
    const notesByDate = new Map(notes.map((n) => [n.note_date, n]));
    return (
      <div style={{ padding: 24, height: "100%", overflowY: "auto" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <Card>
            <Calendar
              cellRender={(date, info) => {
                if (info.type !== "date") return null;
                const key = date.format("YYYY-MM-DD");
                const note = notesByDate.get(key);
                if (!note) return null;
                return (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      handleJumpToDate(note.id);
                    }}
                    style={{ cursor: "pointer", padding: 4 }}
                  >
                    <Tooltip title={note.title}>
                      <Space direction="vertical" size={2} style={{ width: "100%" }}>
                        {note.correction_count > 0 && <Badge color="blue" text={`更正 ${note.correction_count}`} />}
                        {note.vocab_count > 0 && <Badge color="purple" text={`字彙 ${note.vocab_count}`} />}
                        {note.phrase_count > 0 && <Badge color="cyan" text={`語句 ${note.phrase_count}`} />}
                        {note.memo_count > 0 && <Badge color="gold" text={`事項 ${note.memo_count}`} />}
                      </Space>
                    </Tooltip>
                  </div>
                );
              }}
              onSelect={(date, selectInfo) => {
                if (selectInfo.source !== "date") return;
                const key = date.format("YYYY-MM-DD");
                const note = notesByDate.get(key);
                if (note) handleJumpToDate(note.id);
              }}
            />
          </Card>
        </div>
      </div>
    );
  };

  const renderCollectionsView = () => (
    <div style={{ display: "flex", height: "100%" }}>
      {/* Sidebar: collections list */}
      <div style={{ width: 280, borderRight: "1px solid #f0f0f0", display: "flex", flexDirection: "column", background: "#fff" }}>
        <div style={{ padding: 12, borderBottom: "1px solid #f0f0f0" }}>
          <Space.Compact style={{ width: "100%" }}>
            <Input
              placeholder="新收藏夾名稱"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              onPressEnter={handleCreateCollection}
            />
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateCollection}>新增</Button>
          </Space.Compact>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          <List
            dataSource={collections}
            locale={{ emptyText: "尚無收藏夾" }}
            renderItem={(c) => (
              <List.Item
                key={c.id}
                onClick={() => setActiveCollectionId(c.id)}
                style={{
                  cursor: "pointer",
                  padding: "10px 14px",
                  background: activeCollectionId === c.id ? "#e6f4ff" : "transparent",
                  borderLeft: activeCollectionId === c.id ? "3px solid #1677ff" : "3px solid transparent",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <FolderOpenOutlined style={{ color: "#888" }} />
                {renamingId === c.id ? (
                  <Input
                    size="small"
                    value={renameValue}
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onPressEnter={commitRename}
                    onBlur={commitRename}
                    style={{ flex: 1 }}
                  />
                ) : (
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.name}
                  </span>
                )}
                <Tag>{c.item_count}</Tag>
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={(e) => { e.stopPropagation(); startRename(c); }}
                />
                <Popconfirm
                  title={`刪除「${c.name}」？`}
                  okText="刪除"
                  okType="danger"
                  cancelText="取消"
                  onConfirm={(e) => { e?.stopPropagation(); handleDeleteCollection(c.id); }}
                  onCancel={(e) => e?.stopPropagation()}
                >
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={(e) => e.stopPropagation()}
                  />
                </Popconfirm>
              </List.Item>
            )}
          />
        </div>
      </div>
      {/* Right: items in selected collection */}
      <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
        {!activeCollectionId ? (
          <Empty description="選擇或建立一個收藏夾以開始" style={{ marginTop: 100 }} />
        ) : (
          renderItemList("collection")
        )}
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 64px)", background: "#fff" }}>
      <div style={{ borderBottom: "1px solid #f0f0f0", padding: "0 24px", background: "#fafafa", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Tabs
          activeKey={viewMode}
          onChange={(k) => changeViewMode(k as ViewMode)}
          items={[
            { key: "by-date", label: "依日期" },
            { key: "by-type", label: "依類型" },
            { key: "starred", label: <span><StarFilled style={{ color: "#faad14", marginRight: 4 }} />重點</span> },
            { key: "collection", label: <span><FolderOpenOutlined style={{ marginRight: 4 }} />收藏夾</span> },
            { key: "calendar", label: <span><CalendarOutlined style={{ marginRight: 4 }} />月曆</span> },
            { key: "quiz", label: <span><ExperimentOutlined style={{ marginRight: 4 }} />測驗</span> },
          ]}
          style={{ flex: 1 }}
        />
        <Button icon={<DownloadOutlined />} onClick={() => setExportOpen(true)}>匯出</Button>
      </div>
      <div style={{ flex: 1, overflow: "hidden" }}>
        {viewMode === "by-date" && renderByDate()}
        {viewMode === "by-type" && renderCrossList(false)}
        {viewMode === "starred" && renderCrossList(true)}
        {viewMode === "collection" && renderCollectionsView()}
        {viewMode === "calendar" && renderCalendarView()}
        {viewMode === "quiz" && (
          <div style={{ height: "100%", overflowY: "auto", background: "#f5f5f5" }}>
            <QuizPage />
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
                style={{ cursor: "pointer", background: selectedGroupId === g.id ? "#e6f4ff" : "transparent" }}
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

      {/* Export modal */}
      <Modal
        title="匯出每日筆記"
        open={exportOpen}
        onCancel={() => setExportOpen(false)}
        onOk={handleExport}
        okText="匯出"
        cancelText="取消"
        confirmLoading={exporting}
        width={600}
      >
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <div>
            <Text strong>格式</Text>
            <div style={{ marginTop: 6 }}>
              <Radio.Group value={exportFormat} onChange={(e) => setExportFormat(e.target.value)}>
                <Radio.Button value="pdf">PDF</Radio.Button>
                <Radio.Button value="csv">CSV</Radio.Button>
              </Radio.Group>
            </div>
          </div>

          <div>
            <Text strong>範圍</Text>
            <div style={{ marginTop: 6 }}>
              <Radio.Group value={exportRangeType} onChange={(e) => setExportRangeType(e.target.value)}>
                <Radio.Button value="all">全部</Radio.Button>
                <Radio.Button value="single_date">單日</Radio.Button>
                <Radio.Button value="date_range">日期區間</Radio.Button>
                <Radio.Button value="starred">星標</Radio.Button>
                <Radio.Button value="collection">收藏夾</Radio.Button>
              </Radio.Group>
            </div>
            {exportRangeType === "single_date" && (
              <div style={{ marginTop: 8 }}>
                <DatePicker
                  value={exportSingleDate ? dayjs(exportSingleDate) : null}
                  onChange={(d) => setExportSingleDate(d ? d.format("YYYY-MM-DD") : null)}
                />
              </div>
            )}
            {exportRangeType === "date_range" && (
              <div style={{ marginTop: 8 }}>
                <DatePicker.RangePicker
                  value={exportDateRange ? [dayjs(exportDateRange[0]), dayjs(exportDateRange[1])] : null}
                  onChange={(dates: [Dayjs | null, Dayjs | null] | null) => {
                    if (dates && dates[0] && dates[1]) {
                      setExportDateRange([dates[0].format("YYYY-MM-DD"), dates[1].format("YYYY-MM-DD")]);
                    } else {
                      setExportDateRange(null);
                    }
                  }}
                />
              </div>
            )}
            {exportRangeType === "collection" && (
              <div style={{ marginTop: 8 }}>
                <Select
                  style={{ width: "100%" }}
                  value={exportCollectionId ?? undefined}
                  onChange={setExportCollectionId}
                  placeholder="選收藏夾"
                  options={collections.map((c) => ({ label: `${c.name} (${c.item_count})`, value: c.id }))}
                />
              </div>
            )}
          </div>

          <div>
            <Text strong>包含內容</Text>
            <div style={{ marginTop: 6 }}>
              <Checkbox.Group
                value={exportParts}
                onChange={(v) => setExportParts(v as DailyItemType[])}
                options={[
                  { label: "Part 1 用法更正", value: "correction" },
                  { label: "Part 2 字彙整理", value: "vocab" },
                  { label: "Part 3 常見語句", value: "phrase" },
                  { label: "Part 4 記下來的事項", value: "memo" },
                ]}
              />
            </div>
          </div>

          <div>
            <Text strong>排序方式</Text>
            <div style={{ marginTop: 6 }}>
              <Radio.Group value={exportGroupBy} onChange={(e) => setExportGroupBy(e.target.value)}>
                <Radio.Button value="date">依日期分組</Radio.Button>
                <Radio.Button value="type">依類型分組</Radio.Button>
              </Radio.Group>
              <div style={{ marginTop: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {exportGroupBy === "date"
                    ? "每個日期是一個段落，內含當日的各 Part 內容"
                    : "每個 Part 是一個段落，內含所有日期的內容"}
                </Text>
              </div>
            </div>
          </div>
        </Space>
      </Modal>

      {/* Add-to-collection modal */}
      <Modal
        title={`加入收藏夾：${collectionTargetItem?.label ?? ""}`}
        open={collectionTargetItem !== null}
        onCancel={() => setCollectionTargetItem(null)}
        footer={null}
      >
        <Space direction="vertical" style={{ width: "100%" }}>
          <Text>選一個現有收藏夾：</Text>
          <List
            size="small"
            bordered
            style={{ maxHeight: 240, overflowY: "auto" }}
            dataSource={collections}
            locale={{ emptyText: "尚無收藏夾" }}
            renderItem={(c) => (
              <List.Item
                onClick={() => addItemToExistingCollection(c.id)}
                style={{ cursor: "pointer" }}
              >
                <Space>
                  <FolderOpenOutlined />
                  <span>{c.name}</span>
                  <Tag>{c.item_count}</Tag>
                </Space>
              </List.Item>
            )}
          />
          <Text>或建立新收藏夾：</Text>
          <Space.Compact style={{ width: "100%" }}>
            <Input
              placeholder="收藏夾名稱"
              value={collectionModalNewName}
              onChange={(e) => setCollectionModalNewName(e.target.value)}
              onPressEnter={createAndAddToCollection}
            />
            <Button type="primary" icon={<PlusOutlined />} onClick={createAndAddToCollection}>建立並加入</Button>
          </Space.Compact>
        </Space>
      </Modal>
    </div>
  );
}
