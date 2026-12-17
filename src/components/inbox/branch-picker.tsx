"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, Check, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Branch {
  id: string;
  name: string;
  code: string;
}

/**
 * Conversation branch selector for the thread header. Re-reads the
 * branch when the assignee changes because the DB fills an empty
 * branch from the assigned agent's mapping (migration 071).
 */
export function BranchPicker({
  conversationId,
  assignedAgentId,
}: {
  conversationId: string;
  assignedAgentId: string | null;
}) {
  const t = useTranslations("Branches");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("branches")
      .select("id, name, code")
      .order("name")
      .then(({ data }) => setBranches((data as Branch[]) ?? []));
  }, []);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("conversations")
      .select("branch_id")
      .eq("id", conversationId)
      .single()
      .then(({ data }) => {
        if (!cancelled) setBranchId(data?.branch_id ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, assignedAgentId]);

  if (branches.length === 0) return null;

  async function change(next: string | null) {
    const prev = branchId;
    setBranchId(next);
    const { error } = await createClient()
      .from("conversations")
      .update({ branch_id: next })
      .eq("id", conversationId);
    if (error) {
      setBranchId(prev);
      toast.error(t("updateFailed"));
    }
  }

  const current = branches.find((b) => b.id === branchId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md whitespace-nowrap hover:bg-muted",
          current ? "text-primary" : "text-muted-foreground",
        )}
        aria-label={t("branch")}
      >
        <Building2 className="h-3 w-3" />
        <span className="hidden sm:inline">{current ? current.code : t("noBranch")}</span>
        <ChevronDown className="h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 min-w-64 overflow-y-auto border-border bg-popover">
        {branches.map((b) => (
          <DropdownMenuItem
            key={b.id}
            onClick={() => change(b.id)}
            className={cn("text-sm", b.id === branchId ? "text-primary" : "text-popover-foreground")}
          >
            <span className="flex-1">
              {b.name} ({b.code})
            </span>
            {b.id === branchId && <Check className="ml-2 h-3 w-3" />}
          </DropdownMenuItem>
        ))}
        {branchId && (
          <>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem onClick={() => change(null)} className="text-sm text-muted-foreground">
              {t("clearBranch")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
