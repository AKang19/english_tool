export type DiffToken = { type: "equal" | "added" | "removed"; text: string };

function tokenize(s: string): string[] {
  return s.match(/\w+|\s+|[^\w\s]+/g) ?? [];
}

export function diffWords(left: string, right: string): DiffToken[] {
  const a = tokenize(left);
  const b = tokenize(right);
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
