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
  if (touch?.source_level !== "unknown" || !touch.first_inbound_at || !msg?.created_at) {
    return false;
  }
  return Date.parse(touch.first_inbound_at) === Date.parse(msg.created_at);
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
