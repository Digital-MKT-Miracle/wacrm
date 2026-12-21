/**
 * Handoff to "the CRO of the chat's branch": among the branch's members
 * (Settings → Cabang), online ones first, then the fewest open chats.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { derivePresence } from "@/lib/presence";

export interface BranchAgentCandidate {
  user_id: string;
  online: boolean;
  open_chats: number;
}

/** Pure pick: online first, then fewest open chats, then user_id for a stable tie-break. */
export function pickBranchAgent(candidates: BranchAgentCandidate[]): string | null {
  const sorted = [...candidates].sort(
    (a, b) =>
      Number(b.online) - Number(a.online) ||
      a.open_chats - b.open_chats ||
      a.user_id.localeCompare(b.user_id),
  );
  return sorted[0]?.user_id ?? null;
}

/**
 * The agent to assign, or null when the chat has no branch or the branch
 * has no members. Keeps the current assignee when they already belong to
 * the branch (a returning patient stays with their CRO).
 */
export async function findBranchAgent(
  db: SupabaseClient,
  conversationId: string,
): Promise<string | null> {
  const { data: conv } = await db
    .from("conversations")
    .select("account_id, branch_id, assigned_agent_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv?.branch_id) return null;

  const { data: members } = await db
    .from("branch_members")
    .select("user_id")
    .eq("account_id", conv.account_id)
    .eq("branch_id", conv.branch_id);
  const ids = (members ?? []).map((m) => m.user_id as string);
  if (ids.length === 0) return null;
  if (conv.assigned_agent_id && ids.includes(conv.assigned_agent_id)) {
    return conv.assigned_agent_id as string;
  }

  const [{ data: presence }, { data: open }] = await Promise.all([
    db.from("member_presence").select("user_id, status, last_seen_at").in("user_id", ids),
    db
      .from("conversations")
      .select("assigned_agent_id")
      .eq("account_id", conv.account_id)
      .in("assigned_agent_id", ids)
      .in("status", ["open", "pending"]),
  ]);
  const now = Date.now();
  return pickBranchAgent(
    ids.map((user_id) => {
      const p = (presence ?? []).find((r) => r.user_id === user_id);
      return {
        user_id,
        online: p ? derivePresence(p.status, p.last_seen_at, now) === "online" : false,
        open_chats: (open ?? []).filter((c) => c.assigned_agent_id === user_id).length,
      };
    }),
  );
}
