"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { browserTimeZone } from "@/lib/dashboard/overview";
import { toCsv } from "@/lib/branches";
import { BarChart } from "@/components/tremor/bar-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// Sentinel the report_chats RPC reads as "conversations without a branch".
const NO_BRANCH = "00000000-0000-0000-0000-000000000000";

interface ReportRow {
  id: string;
  created_at: string;
  status: string;
  contact_name: string | null;
  phone: string;
  branch: string | null;
  branch_code: string | null;
  agent: string | null;
  tags: string[];
}
interface Report {
  total: number;
  unique_contacts: number;
  unique_tags: number;
  by_branch: { branch_id: string | null; name: string | null; code: string | null; count: number }[];
  by_tag: { tag_id: string; name: string; color: string; count: number; open: number; closed: number }[];
  rows: ReportRow[];
}

const SELECT_CLASS =
  "h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary";

function isoDay(d: Date) {
  const tz = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - tz).toISOString().slice(0, 10);
}

export default function ReportsPage() {
  const t = useTranslations("Reports");
  const format = useFormatter();
  const today = isoDay(new Date());
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const [branch, setBranch] = useState("");
  const [tag, setTag] = useState("");
  const [branches, setBranches] = useState<{ id: string; name: string; code: string }[]>([]);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  // Loading = the shown report doesn't match the current filters yet.
  const key = `${from}|${to}|${branch}|${tag}`;
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== key;

  useEffect(() => {
    const supabase = createClient();
    supabase.from("branches").select("id, name, code").order("name").then(({ data }) => setBranches(data ?? []));
    supabase.from("tags").select("id, name").order("name").then(({ data }) => setTags(data ?? []));
  }, []);

  const load = useCallback(async () => {
    if (!from || !to || to < from) return;
    const { data, error } = await createClient().rpc("report_chats", {
      p_from: from,
      p_to: to,
      p_tz: browserTimeZone(),
      p_branch: branch || null,
      p_tag: tag || null,
    });
    setLoadedKey(key);
    if (error) {
      toast.error(t("loadFailed"));
      return;
    }
    setReport(data as Report);
  }, [from, to, branch, tag, key, t]);

  useEffect(() => {
    // State is only set after the RPC resolves; this effect is the fetch-on-filter-change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const chatsLabel = t("chats");
  const branchData = useMemo(
    () =>
      (report?.by_branch ?? []).map((b) => ({
        label: b.name ? `${b.name} (${b.code})` : t("noBranch"),
        [chatsLabel]: b.count,
      })),
    [report, chatsLabel, t],
  );
  const tagData = useMemo(
    () => (report?.by_tag ?? []).slice(0, 10).map((x) => ({ label: x.name, [chatsLabel]: x.count })),
    [report, chatsLabel],
  );

  function download() {
    if (!report) return;
    const csv = toCsv([
      [t("colDate"), t("colContact"), t("colPhone"), t("colBranch"), t("colBranchCode"), t("colAgent"), t("colStatus"), t("colTags")],
      ...report.rows.map((r) => [
        new Date(r.created_at).toLocaleString(),
        r.contact_name,
        r.phone,
        r.branch,
        r.branch_code,
        r.agent,
        r.status,
        r.tags.join("; "),
      ]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `chats_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("from")}
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={SELECT_CLASS} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("to")}
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={SELECT_CLASS} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("branch")}
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className={SELECT_CLASS}>
              <option value="">{t("allBranches")}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
              <option value={NO_BRANCH}>{t("noBranch")}</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("tag")}
            <select value={tag} onChange={(e) => setTag(e.target.value)} className={SELECT_CLASS}>
              <option value="">{t("allTags")}</option>
              {tags.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            onClick={() => {
              setLoadedKey("");
              load();
            }}
            disabled={loading}
          >
            <RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} />
            {t("refresh")}
          </Button>
          <Button onClick={download} disabled={!report || report.rows.length === 0}>
            <Download className="size-4" />
            {t("download")}
          </Button>
        </CardContent>
      </Card>

      {!report ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              [t("totalChats"), report.total],
              [t("uniqueContacts"), report.unique_contacts],
              [t("uniqueTags"), report.unique_tags],
            ].map(([label, value]) => (
              <Card key={label as string}>
                <CardContent className="pt-6">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="mt-1 text-3xl font-semibold text-foreground">{format.number(value as number)}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("chatsPerBranch")}</CardTitle>
              </CardHeader>
              <CardContent>
                {branchData.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("noData")}</p>
                ) : (
                  <BarChart
                    className="h-72"
                    data={branchData}
                    index="label"
                    categories={[chatsLabel]}
                    colors={["teal"]}
                    layout="vertical"
                    yAxisWidth={160}
                    showLegend={false}
                    valueFormatter={(v) => format.number(v)}
                  />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("topTags")}</CardTitle>
              </CardHeader>
              <CardContent>
                {tagData.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("noData")}</p>
                ) : (
                  <BarChart
                    className="h-72"
                    data={tagData}
                    index="label"
                    categories={[chatsLabel]}
                    colors={["violet"]}
                    layout="vertical"
                    yAxisWidth={160}
                    showLegend={false}
                    valueFormatter={(v) => format.number(v)}
                  />
                )}
              </CardContent>
            </Card>
          </div>

          {report.by_tag.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("tagCards")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {report.by_tag.map((x) => (
                  <button
                    key={x.tag_id}
                    type="button"
                    onClick={() => setTag(x.tag_id)}
                    className="rounded-lg border border-border p-3 text-left hover:bg-muted"
                  >
                    <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <span className="size-2.5 rounded-full" style={{ backgroundColor: x.color }} />
                      {x.name}
                    </span>
                    <span className="mt-1 block text-2xl font-semibold text-foreground">{format.number(x.count)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("openClosed", { open: x.open, closed: x.closed })}
                    </span>
                  </button>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("chatList")} ({format.number(report.rows.length)})
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">{t("colDate")}</th>
                    <th className="py-2 pr-3">{t("colContact")}</th>
                    <th className="py-2 pr-3">{t("colPhone")}</th>
                    <th className="py-2 pr-3">{t("colBranch")}</th>
                    <th className="py-2 pr-3">{t("colAgent")}</th>
                    <th className="py-2 pr-3">{t("colStatus")}</th>
                    <th className="py-2">{t("colTags")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.rows.slice(0, 500).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {format.dateTime(new Date(r.created_at), { dateStyle: "medium", timeStyle: "short" })}
                      </td>
                      <td className="py-2 pr-3">{r.contact_name || "—"}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{r.phone}</td>
                      <td className="py-2 pr-3">{r.branch_code ?? "—"}</td>
                      <td className="py-2 pr-3">{r.agent ?? "—"}</td>
                      <td className="py-2 pr-3">{r.status}</td>
                      <td className="py-2">{r.tags.join(", ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.rows.length > 500 && (
                <p className="mt-3 text-xs text-muted-foreground">{t("tableCapped")}</p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
