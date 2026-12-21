/**
 * "Where did you hear about us?" support for flows (clinic pack 5.1).
 *
 * A `first_inbound_message` flow whose trigger_config has
 * `unknown_source: true` starts on the first message of every new
 * conversation touch whose source is still `unknown` (instead of only on
 * a contact's first-ever message). A list row / button whose reply_id is
 * `source:<channel>` saves the answer on that touch as `self_reported`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { addContactTagAndDispatch } from "@/lib/contacts/tag-events";

export const SOURCE_REPLY_PREFIX = "source:";

async function currentTouchId(
  db: SupabaseClient,
  conversationId: string,
): Promise<string | null> {
  const { data } = await db
    .from("conversations")
    .select("current_touch_id")
    .eq("id", conversationId)
    .maybeSingle();
  return (data?.current_touch_id as string | null) ?? null;
}

/**
 * True when this inbound message is the one that opened (or first landed
 * on) the conversation's current touch and that touch has no known source.
 * The messages trigger has already run by the time flows dispatch.
 */
export async function isNewUnknownTouch(
  db: SupabaseClient,
  conversationId: string,
  metaMessageId: string,
  anySource = false,
): Promise<boolean> {
  const touchId = await currentTouchId(db, conversationId);
  if (!touchId) return false;
  const [{ data: touch }, { data: msg }] = await Promise.all([
    db
      .from("conversation_touches")
      .select("source_level, first_inbound_at")
      .eq("id", touchId)
      .maybeSingle(),
    db
      .from("messages")
      .select("created_at")
      .eq("conversation_id", conversationId)
      .eq("message_id", metaMessageId)
      .maybeSingle(),
  ]);
  if (
    !touch ||
    (!anySource && touch.source_level !== "unknown") ||
    !touch.first_inbound_at ||
    !msg?.created_at
  ) {
    return false;
  }
  return Date.parse(touch.first_inbound_at) === Date.parse(msg.created_at);
}

/**
 * Run vars seeded when a flow starts, so plain `var` conditions can
 * branch on them: `source_level` (unknown / code / meta_referral / ...)
 * and `branch_code` (absent when the chat has no branch yet). A chat
 * without a branch whose touch came from a branch's campaign code
 * adopts that branch first.
 */
export async function seedConversationVars(
  db: SupabaseClient,
  conversationId: string,
): Promise<Record<string, string>> {
  const { data: conv } = await db
    .from("conversations")
    .select("current_touch_id, branch_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return {};
  const { data: touch } = conv.current_touch_id
    ? await db
        .from("conversation_touches")
        .select("source_level, campaign_code_id")
        .eq("id", conv.current_touch_id)
        .maybeSingle()
    : { data: null };
  let branchId = (conv.branch_id as string | null) ?? null;
  if (!branchId && touch?.campaign_code_id) {
    const { data: code } = await db
      .from("campaign_codes")
      .select("branch_id")
      .eq("id", touch.campaign_code_id)
      .maybeSingle();
    branchId = (code?.branch_id as string | null) ?? null;
    if (branchId) await setConversationBranch(db, conversationId, branchId);
  }
  const { data: branch } = branchId
    ? await db.from("branches").select("code").eq("id", branchId).maybeSingle()
    : { data: null };
  const vars: Record<string, string> = {};
  if (touch?.source_level) vars.source_level = touch.source_level as string;
  if (branch?.code) vars.branch_code = branch.code as string;
  return vars;
}

/**
 * Side effects of a tapped list row / button, chosen by reply_id prefix:
 *   `source:<channel>` → self-reported source on the touch
 *   `branch:<code>`    → the chat's branch (case-insensitive branch code)
 *   `tag:<name>`       → tag on the contact, created if missing
 */
export async function applyReplyEffects(
  db: SupabaseClient,
  run: { account_id: string; user_id: string; conversation_id: string | null; contact_id: string | null },
  replyId: string,
): Promise<void> {
  if (!run.conversation_id) return;
  if (replyId.startsWith(SOURCE_REPLY_PREFIX)) {
    await saveSelfReportedSource(db, run.conversation_id, replyId);
  } else if (replyId.startsWith(BRANCH_REPLY_PREFIX)) {
    await saveBranchChoice(db, run.account_id, run.conversation_id, replyId.slice(BRANCH_REPLY_PREFIX.length));
  } else if (replyId.startsWith(TAG_REPLY_PREFIX) && run.contact_id) {
    await addTagByName(db, run, run.conversation_id, run.contact_id, replyId.slice(TAG_REPLY_PREFIX.length).trim());
  }
}

export const BRANCH_REPLY_PREFIX = "branch:";
export const TAG_REPLY_PREFIX = "tag:";

async function saveBranchChoice(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
  code: string,
): Promise<void> {
  if (!code) return;
  // ilike without wildcards = case-insensitive equality; codes are unique per account on lower(code).
  const { data: branch } = await db
    .from("branches")
    .select("id")
    .eq("account_id", accountId)
    .ilike("code", code.replace(/[%_\\]/g, "\\$&"))
    .maybeSingle();
  if (!branch) {
    console.error("[flows] branch reply with unknown code:", code);
    return;
  }
  await setConversationBranch(db, conversationId, branch.id as string);
}

/** Chat branch + current touch's branch + an empty contact home branch. */
async function setConversationBranch(
  db: SupabaseClient,
  conversationId: string,
  branchId: string,
): Promise<void> {
  const { data: conv } = await db
    .from("conversations")
    .update({ branch_id: branchId })
    .eq("id", conversationId)
    .select("current_touch_id, contact_id")
    .maybeSingle();
  await Promise.all([
    conv?.current_touch_id
      ? db.from("conversation_touches").update({ branch_id: branchId }).eq("id", conv.current_touch_id)
      : null,
    // Only fills an empty home branch; a patient's existing home branch stays.
    conv?.contact_id
      ? db.from("contacts").update({ home_branch_id: branchId }).eq("id", conv.contact_id).is("home_branch_id", null)
      : null,
  ]);
}

async function addTagByName(
  db: SupabaseClient,
  run: { account_id: string; user_id: string },
  conversationId: string,
  contactId: string,
  name: string,
): Promise<void> {
  if (!name) return;
  const { data: found } = await db
    .from("tags")
    .select("id")
    .eq("account_id", run.account_id)
    .eq("name", name)
    .limit(1)
    .maybeSingle();
  let tagId = (found?.id as string | undefined) ?? null;
  if (!tagId) {
    const { data: created, error } = await db
      .from("tags")
      .insert({ account_id: run.account_id, user_id: run.user_id, name })
      .select("id")
      .maybeSingle();
    if (error) console.error("[flows] creating tag failed:", error.message);
    tagId = (created?.id as string | undefined) ?? null;
  }
  if (!tagId) return;
  await addContactTagAndDispatch({
    db,
    accountId: run.account_id,
    contactId,
    tagId,
    context: { conversation_id: conversationId },
  });
}

/**
 * Saves a `source:<channel>` answer on the current touch. Only overwrites
 * a touch still at `unknown`, so a later code / referral wins. The DB
 * CHECK on source_channel rejects anything outside its list.
 */
export async function saveSelfReportedSource(
  db: SupabaseClient,
  conversationId: string,
  replyId: string,
): Promise<boolean> {
  if (!replyId.startsWith(SOURCE_REPLY_PREFIX)) return false;
  const channel = replyId.slice(SOURCE_REPLY_PREFIX.length);
  const touchId = await currentTouchId(db, conversationId);
  if (!touchId || !channel) return false;
  const { data, error } = await db
    .from("conversation_touches")
    .update({ source_level: "self_reported", source_channel: channel })
    .eq("id", touchId)
    .eq("source_level", "unknown")
    .select("id");
  if (error) {
    console.error("[flows] saving self-reported source failed:", error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}
