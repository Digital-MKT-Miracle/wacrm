/**
 * End-to-end: campaign source per chat (clinic pack 5.1) against a real
 * local Supabase (`supabase start`, then `supabase db reset`). Skipped
 * unless SUPABASE_E2E_URL and SUPABASE_E2E_SERVICE_ROLE_KEY are set; see
 * .github/workflows/migrations.yml. Drives the real webhook route with
 * signed payloads; only Meta's Graph API is stubbed.
 */
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL_ = process.env.SUPABASE_E2E_URL;
const KEY = process.env.SUPABASE_E2E_SERVICE_ROLE_KEY;

const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (cb: () => Promise<unknown>) => void pending.push(cb()),
}));

const PHONE_NUMBER_ID = "e2e-pnid-1";
let ts = Math.floor(Date.now() / 1000) - 600;

describe.skipIf(!URL_ || !KEY)("campaign source per chat (e2e)", () => {
  let db: SupabaseClient;
  let accountId: string;
  let POST: (req: Request) => Promise<unknown>;
  const realFetch = globalThis.fetch;

  async function send(from: string, message: Record<string, unknown>) {
    ts += 1;
    const body = JSON.stringify({
      entry: [
        {
          id: "waba-e2e",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: PHONE_NUMBER_ID },
                contacts: [{ wa_id: from, profile: { name: "E2E" } }],
                messages: [{ from, id: `wamid.e2e.${from}.${ts}`, timestamp: String(ts), ...message }],
              },
            },
          ],
        },
      ],
    });
    const sig = crypto.createHmac("sha256", process.env.META_APP_SECRET!).update(body).digest("hex");
    const res = (await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "x-hub-signature-256": `sha256=${sig}`, "content-type": "application/json" },
        body,
      }),
    )) as Response;
    expect(res.status).toBe(200);
    await Promise.all(pending.splice(0));
  }

  async function currentTouch(from: string) {
    const { data: msg } = await db
      .from("messages")
      .select("conversation_id")
      .like("message_id", `wamid.e2e.${from}.%`)
      .limit(1)
      .single();
    const { data: conv } = await db
      .from("conversations")
      .select("id, contact_id, current_touch_id")
      .eq("id", msg!.conversation_id)
      .single();
    const { data: touches } = await db.from("conversation_touches").select("*").eq("conversation_id", conv!.id);
    return { conv: conv!, touches: touches!, touch: touches!.find((t) => t.id === conv!.current_touch_id) };
  }

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = URL_;
    process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;
    db = createClient(URL_!, KEY!, { auth: { persistSession: false } });

    // Meta Graph API stub: any send returns a wamid; everything else is real.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ messages: [{ id: `wamid.out.${Date.now()}` }] }), { status: 200 });
      }
      return realFetch(input, init);
    });

    const { data: created, error } = await db.auth.admin.createUser({
      email: `e2e-${Date.now()}@ci.test`,
      email_confirm: true,
    });
    if (error) throw error;
    const userId = created.user.id;
    const { data: profile } = await db.from("profiles").select("account_id").eq("user_id", userId).single();
    accountId = profile!.account_id;

    const { encrypt } = await import("@/lib/whatsapp/encryption");
    await db.from("whatsapp_config").delete().eq("phone_number_id", PHONE_NUMBER_ID);
    const cfg = await db.from("whatsapp_config").insert({
      user_id: userId,
      account_id: accountId,
      phone_number_id: PHONE_NUMBER_ID,
      access_token: encrypt("e2e-token"),
      status: "connected",
      registered_at: new Date().toISOString(),
      mirror_inbound_media: false,
    });
    if (cfg.error) throw cfg.error;

    const code = await db.from("campaign_codes").insert({ account_id: accountId, code: "PROMO-BPN", channel: "google" });
    if (code.error) throw code.error;

    // The "source question" starter flow, cloned and activated.
    const { getFlowTemplate } = await import("@/lib/flows/templates");
    const tpl = getFlowTemplate("source_question")!;
    const { data: flow, error: flowErr } = await db
      .from("flows")
      .insert({
        user_id: userId,
        account_id: accountId,
        name: tpl.name,
        status: "active",
        trigger_type: tpl.trigger_type,
        trigger_config: tpl.trigger_config,
        entry_node_id: tpl.entry_node_id,
      })
      .select("id")
      .single();
    if (flowErr) throw flowErr;
    const nodes = await db
      .from("flow_nodes")
      .insert(tpl.nodes.map((n) => ({ flow_id: flow.id, node_key: n.node_key, node_type: n.node_type, config: n.config })));
    if (nodes.error) throw nodes.error;

    ({ POST } = await import("./route"));
  }, 60_000);

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("a click-to-WhatsApp referral opens a meta_referral touch that owns the first message", async () => {
    await send("15550000101", {
      type: "text",
      text: { body: "Halo, mau tanya promo" },
      referral: { source_type: "ad", source_id: "120200000000001", source_url: "https://fb.me/x", ctwa_clid: "CLID1" },
    });

    const { conv, touches, touch } = await currentTouch("15550000101");
    expect(touches).toHaveLength(1);
    expect(touch).toMatchObject({ source_level: "meta_referral", source_channel: "meta_ctwa", ad_id: "120200000000001", ctwa_clid: "CLID1" });
    expect(touch.first_inbound_at).not.toBeNull();

    const { data: contact } = await db.from("contacts").select("referral_source, last_referral_source").eq("id", conv.contact_id).single();
    expect(contact!.referral_source).toMatchObject({ source_id: "120200000000001" });
    expect(contact!.last_referral_source).toMatchObject({ ctwa_clid: "CLID1" });

    // A known source: the source question must not be asked.
    const { count } = await db.from("flow_runs").select("id", { count: "exact", head: true }).eq("conversation_id", conv.id);
    expect(count).toBe(0);
  }, 30_000);

  it("a message containing a campaign code opens a code touch", async () => {
    await send("15550000102", { type: "text", text: { body: "Halo kak, kode #promo-bpn ya" } });

    const { touch } = await currentTouch("15550000102");
    const { data: code } = await db.from("campaign_codes").select("id").eq("account_id", accountId).eq("code", "PROMO-BPN").single();
    expect(touch).toMatchObject({ source_level: "code", source_channel: "google", campaign_code_id: code!.id });
  }, 30_000);

  it("an unknown chat gets the source question and the tapped answer is saved as self_reported", async () => {
    await send("15550000103", { type: "text", text: { body: "Halo" } });

    let { touch } = await currentTouch("15550000103");
    expect(touch).toMatchObject({ source_level: "unknown" });
    const { data: runs } = await db.from("flow_runs").select("status, current_node_key").eq("conversation_id", touch.conversation_id);
    expect(runs).toEqual([{ status: "active", current_node_key: "ask" }]);

    await send("15550000103", {
      type: "interactive",
      interactive: { type: "list_reply", list_reply: { id: "source:tiktok", title: "TikTok" } },
    });

    ({ touch } = await currentTouch("15550000103"));
    expect(touch).toMatchObject({ source_level: "self_reported", source_channel: "tiktok" });
  }, 30_000);
});
