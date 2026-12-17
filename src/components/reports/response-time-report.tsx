"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { browserTimeZone } from "@/lib/dashboard/overview";
import { formatMinutes } from "@/lib/report-format";
import { BarChart } from "@/components/tremor/bar-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Stat {
  median_minutes: number | null;
  avg_minutes: number | null;
  within_target: number;
}
interface ResponseReport {
  target_minutes: number;
  turns: number;
  answered: number;
  unanswered: number;
  median_minutes: number | null;
  avg_minutes: number | null;
  first_median_minutes: number | null;
  first_count: number;
  within_target: number;
  buckets: Record<"lt1" | "1to5" | "5to15" | "15to60" | "1to4h" | "gt4h", number>;
  by_agent: (Stat & { user_id: string; name: string; replies: number })[];
  by_branch: (Stat & { branch_id: string | null; name: string | null; code: string | null; turns: number; unanswered: number })[];
}

const BUCKETS = ["lt1", "1to5", "5to15", "15to60", "1to4h", "gt4h"] as const;

/** Response time tab of the Reports page (RPC report_response_times, migration 072). */
export function ResponseTimeReport({
  from,
  to,
  branch,
  tag,
}: {
  from: string;
  to: string;
  branch: string;
  tag: string;
}) {
  const t = useTranslations("Reports.response");
  const format = useFormatter();
  const key = `${from}|${to}|${branch}|${tag}`;
  const [result, setResult] = useState<{ key: string; data: ResponseReport | null } | null>(null);

  useEffect(() => {
    if (!from || !to || to < from) return;
    let cancelled = false;
    createClient()
      .rpc("report_response_times", {
        p_from: from,
        p_to: to,
        p_tz: browserTimeZone(),
        p_branch: branch || null,
        p_tag: tag || null,
      })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error(t("loadFailed"));
        setResult({ key, data: error ? null : (data as ResponseReport) });
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, branch, tag, key, t]);

  const countLabel = t("replies");
  const bucketData = useMemo(
    () => BUCKETS.map((b) => ({ label: t(`bucket_${b}`), [countLabel]: result?.data?.buckets[b] ?? 0 })),
    [result, t, countLabel],
  );

  if (!result || result.key !== key) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  const r = result.data;
  if (!r) return null;

  const pct = (n: number, of: number) => (of ? format.number(n / of, { style: "percent" }) : "—");

  const kpis: [string, string, string?][] = [
    [t("firstResponse"), formatMinutes(r.first_median_minutes), t("medianOf", { count: r.first_count })],
    [t("medianResponse"), formatMinutes(r.median_minutes), t("avg", { value: formatMinutes(r.avg_minutes) })],
    [t("withinTarget", { target: formatMinutes(r.target_minutes) }), pct(r.within_target, r.answered), t("ofAnswered", { count: r.answered })],
    [t("unanswered"), format.number(r.unanswered), t("ofQuestions", { count: r.turns })],
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map(([label, value, hint]) => (
          <Card key={label}>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 text-3xl font-semibold text-foreground">{value}</p>
              {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("distribution")}</CardTitle>
        </CardHeader>
        <CardContent>
          {r.answered === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noData")}</p>
          ) : (
            <BarChart
              className="h-64"
              data={bucketData}
              index="label"
              categories={[countLabel]}
              colors={["teal"]}
              yAxisWidth={36}
              showLegend={false}
              valueFormatter={(v) => format.number(v)}
            />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("byAgent")}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t("agent")}</th>
                  <th className="py-2 pr-3 text-right">{t("replies")}</th>
                  <th className="py-2 pr-3 text-right">{t("median")}</th>
                  <th className="py-2 pr-3 text-right">{t("average")}</th>
                  <th className="py-2 text-right">{t("sla")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {r.by_agent.map((a) => (
                  <tr key={a.user_id ?? "none"}>
                    <td className="py-2 pr-3">{a.name}</td>
                    <td className="py-2 pr-3 text-right">{format.number(a.replies)}</td>
                    <td className="py-2 pr-3 text-right">{formatMinutes(a.median_minutes)}</td>
                    <td className="py-2 pr-3 text-right">{formatMinutes(a.avg_minutes)}</td>
                    <td className="py-2 text-right">{pct(a.within_target, a.replies)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.by_agent.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{t("noData")}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("byBranch")}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t("branch")}</th>
                  <th className="py-2 pr-3 text-right">{t("questions")}</th>
                  <th className="py-2 pr-3 text-right">{t("unanswered")}</th>
                  <th className="py-2 pr-3 text-right">{t("median")}</th>
                  <th className="py-2 text-right">{t("sla")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {r.by_branch.map((b) => (
                  <tr key={b.branch_id ?? "none"}>
                    <td className="py-2 pr-3">{b.name ? `${b.name} (${b.code})` : t("noBranch")}</td>
                    <td className="py-2 pr-3 text-right">{format.number(b.turns)}</td>
                    <td className="py-2 pr-3 text-right">{format.number(b.unanswered)}</td>
                    <td className="py-2 pr-3 text-right">{formatMinutes(b.median_minutes)}</td>
                    <td className="py-2 text-right">{pct(b.within_target, b.turns - b.unanswered)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.by_branch.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{t("noData")}</p>}
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
