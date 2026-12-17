"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, Loader2, Trash2, UsersRound } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SettingsPanelHead } from "./settings-panel-head";
import { parseBranchLines } from "@/lib/branches";

interface Branch {
  id: string;
  name: string;
  code: string;
}
interface Member {
  user_id: string;
  full_name: string;
}

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Branches (Settings → Branches): create branches, bulk-paste a list
 * ("Name (CODE)" per line), and map each team member to a branch so
 * their conversations are tagged with it automatically.
 */
export function BranchesSettings() {
  const supabase = createClient();
  const { accountId, canEditSettings } = useAuth();
  const t = useTranslations("Branches");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [bulk, setBulk] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [b, m, res] = await Promise.all([
      supabase.from("branches").select("id, name, code").order("name"),
      supabase.from("branch_members").select("user_id, branch_id"),
      fetch("/api/account/members").then((r) => (r.ok ? r.json() : { members: [] })),
    ]);
    setBranches((b.data as Branch[]) ?? []);
    setMapping(Object.fromEntries((m.data ?? []).map((r) => [r.user_id, r.branch_id])));
    setMembers(res.members ?? []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function addBranches(rows: { name: string; code: string }[]) {
    if (!accountId || rows.length === 0) return;
    setSaving(true);
    const { error } = await supabase
      .from("branches")
      .insert(rows.map((r) => ({ ...r, account_id: accountId })));
    setSaving(false);
    if (error) {
      toast.error(error.code === "23505" ? t("duplicateCode") : t("saveFailed"));
      return;
    }
    toast.success(t("added", { count: rows.length }));
    setName("");
    setCode("");
    setBulk("");
    load();
  }

  async function removeBranch(id: string) {
    if (!window.confirm(t("deleteConfirm"))) return;
    const { error } = await supabase.from("branches").delete().eq("id", id);
    if (error) return toast.error(t("saveFailed"));
    load();
  }

  async function setMemberBranch(userId: string, branchId: string) {
    if (!accountId) return;
    const { error } = branchId
      ? await supabase
          .from("branch_members")
          .upsert({ account_id: accountId, user_id: userId, branch_id: branchId })
      : await supabase.from("branch_members").delete().eq("user_id", userId);
    if (error) return toast.error(t("saveFailed"));
    setMapping((prev) => {
      const next = { ...prev };
      if (branchId) next[userId] = branchId;
      else delete next[userId];
      return next;
    });
  }

  const bulkRows = parseBranchLines(bulk);

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Building2 className="size-4 text-primary" />
            {t("listTitle")}
          </CardTitle>
          <CardDescription>{t("listDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : branches.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {branches.map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="flex-1 text-foreground">{b.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{b.code}</span>
                  {canEditSettings && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("delete", { name: b.name })}
                      onClick={() => removeBranch(b.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canEditSettings && (
            <>
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (name.trim() && code.trim())
                    addBranches([{ name: name.trim(), code: code.trim() }]);
                }}
              >
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("namePlaceholder")}
                  aria-label={t("name")}
                  maxLength={100}
                />
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t("codePlaceholder")}
                  aria-label={t("code")}
                  maxLength={30}
                  className="sm:max-w-40"
                />
                <Button type="submit" disabled={saving || !name.trim() || !code.trim()}>
                  {t("add")}
                </Button>
              </form>

              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">{t("bulkHint")}</p>
                <Textarea
                  value={bulk}
                  onChange={(e) => setBulk(e.target.value)}
                  rows={5}
                  placeholder={"Balikpapan (BPN)\nMiracle Yogjakarta (ygk)"}
                  aria-label={t("bulkLabel")}
                />
                <Button
                  variant="outline"
                  disabled={saving || bulkRows.length === 0}
                  onClick={() => addBranches(bulkRows)}
                >
                  {t("bulkAdd", { count: bulkRows.length })}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <UsersRound className="size-4 text-primary" />
            {t("mappingTitle")}
          </CardTitle>
          <CardDescription>{t("mappingDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex-1 text-foreground">{m.full_name || "—"}</span>
                <select
                  className={`${SELECT_CLASS} max-w-64`}
                  value={mapping[m.user_id] ?? ""}
                  disabled={!canEditSettings || branches.length === 0}
                  onChange={(e) => setMemberBranch(m.user_id, e.target.value)}
                  aria-label={t("memberBranch", { name: m.full_name })}
                >
                  <option value="">{t("noBranch")}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}
