"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Megaphone, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SettingsPanelHead } from "./settings-panel-head";
import { normalizeCampaignCode } from "@/lib/branches";

/** campaign_codes.channel values (CHECK constraint). */
const CODE_CHANNELS = ["meta", "google", "youtube", "tiktok", "instagram", "linktree", "kol", "organic", "other"] as const;

interface CampaignCode {
  id: string;
  code: string;
  channel: string;
  campaign_name: string | null;
  branches: { code: string } | null;
}
interface Branch {
  id: string;
  name: string;
  code: string;
}

const SELECT_CLASS =
  "h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary";

/**
 * Settings → Campaign codes: the codes patients type in their first
 * message (e.g. "PROMO-BPN"). The messages trigger matches them to
 * attribute each chat. Codes are stored upper case without '#'.
 */
export function CampaignCodesSettings() {
  const supabase = createClient();
  const { accountId, canEditSettings } = useAuth();
  const t = useTranslations("CampaignCodes");

  const [codes, setCodes] = useState<CampaignCode[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [code, setCode] = useState("");
  const [channel, setChannel] = useState<string>("meta");
  const [branchId, setBranchId] = useState("");
  const [campaignName, setCampaignName] = useState("");

  const load = useCallback(async () => {
    const [c, b] = await Promise.all([
      supabase
        .from("campaign_codes")
        .select("id, code, channel, campaign_name, branches(code)")
        .order("code"),
      supabase.from("branches").select("id, name, code").order("name"),
    ]);
    setCodes((c.data as unknown as CampaignCode[]) ?? []);
    setBranches((b.data as Branch[]) ?? []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const normalized = normalizeCampaignCode(code);

  async function add() {
    if (!accountId || normalized.length < 3) return;
    setSaving(true);
    const { error } = await supabase.from("campaign_codes").insert({
      account_id: accountId,
      code: normalized,
      channel,
      branch_id: branchId || null,
      campaign_name: campaignName.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error(error.code === "23505" ? t("duplicateCode") : t("saveFailed"));
      return;
    }
    setCode("");
    setCampaignName("");
    load();
  }

  async function remove(id: string) {
    if (!window.confirm(t("deleteConfirm"))) return;
    const { error } = await supabase.from("campaign_codes").delete().eq("id", id);
    if (error) return toast.error(t("saveFailed"));
    load();
  }

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Megaphone className="size-4 text-primary" />
            {t("listTitle")}
          </CardTitle>
          <CardDescription>{t("listDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : codes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {codes.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="font-mono text-foreground">{c.code}</span>
                  <span className="text-muted-foreground">{t(`channel.${c.channel}`)}</span>
                  <span className="font-mono text-xs text-muted-foreground">{c.branches?.code ?? ""}</span>
                  <span className="flex-1 truncate text-muted-foreground">{c.campaign_name ?? ""}</span>
                  {canEditSettings && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("delete", { code: c.code })}
                      onClick={() => remove(c.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canEditSettings && (
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="PROMO-BPN"
                aria-label={t("code")}
                maxLength={61}
              />
              <select
                className={SELECT_CLASS}
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                aria-label={t("channelLabel")}
              >
                {CODE_CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t(`channel.${c}`)}
                  </option>
                ))}
              </select>
              <select
                className={SELECT_CLASS}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                aria-label={t("branch")}
              >
                <option value="">{t("allBranches")}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
              <Input
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder={t("campaignName")}
                aria-label={t("campaignName")}
                maxLength={200}
              />
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {normalized ? t("willSave", { code: normalized }) : t("codeHint")}
              </p>
              <Button type="submit" disabled={saving || normalized.length < 3} className="sm:col-span-2 sm:w-fit">
                {t("add")}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
