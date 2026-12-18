/**
 * Parse a pasted branch list, one per line: "Name (CODE)" or
 * "Name, CODE" / "Name<TAB>CODE". Lines without a code are skipped;
 * repeated codes (case-insensitive) keep the first.
 */
export function parseBranchLines(text: string): { name: string; code: string }[] {
  const seen = new Set<string>();
  const out: { name: string; code: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(.+?)\s*\(([^()]+)\)$/) ?? line.match(/^(.+?)\s*[,\t]\s*(.+)$/);
    if (!m) continue;
    const name = m[1].trim().slice(0, 100);
    const code = m[2].trim().slice(0, 30);
    if (!name || !code || seen.has(code.toLowerCase())) continue;
    seen.add(code.toLowerCase());
    out.push({ name, code });
  }
  return out;
}

/** RFC 4180 CSV with a BOM so Excel opens UTF-8 names correctly. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    // Leading =,+,-,@ would run as a formula in Excel.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** campaign_codes.code form: trimmed, upper case, no leading '#'. */
export function normalizeCampaignCode(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim().toUpperCase();
}
