import { useMemo } from "react";
import { Tag } from "antd";
import { diffWords } from "../utils/diff";

const REMOVED_STYLE: React.CSSProperties = {
  backgroundColor: "#ffccc7",
  textDecoration: "line-through",
  color: "#a8071a",
  padding: "0 2px",
  borderRadius: 2,
};
const ADDED_STYLE: React.CSSProperties = {
  backgroundColor: "#d9f7be",
  fontWeight: 600,
  color: "#135200",
  padding: "0 2px",
  borderRadius: 2,
};

export function DiffView({
  left,
  right,
  leftLabel = "原句",
  rightLabel = "更正",
  leftColor = "red",
  rightColor = "green",
}: {
  left: string;
  right: string;
  leftLabel?: string;
  rightLabel?: string;
  leftColor?: string;
  rightColor?: string;
}) {
  const tokens = useMemo(() => diffWords(left, right), [left, right]);
  return (
    <div style={{ lineHeight: 1.8 }}>
      <div style={{ marginBottom: 4 }}>
        <Tag color={leftColor}>{leftLabel}</Tag>
        <span style={{ marginLeft: 4 }}>
          {tokens.map((t, idx) => {
            if (t.type === "added") return null;
            return <span key={idx} style={t.type === "removed" ? REMOVED_STYLE : undefined}>{t.text}</span>;
          })}
        </span>
      </div>
      <div>
        <Tag color={rightColor}>{rightLabel}</Tag>
        <span style={{ marginLeft: 4 }}>
          {tokens.map((t, idx) => {
            if (t.type === "removed") return null;
            return <span key={idx} style={t.type === "added" ? ADDED_STYLE : undefined}>{t.text}</span>;
          })}
        </span>
      </div>
    </div>
  );
}
