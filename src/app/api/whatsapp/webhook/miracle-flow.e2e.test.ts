/**
 * End-to-end: the "Miracle new chat" starter flow against a real local
 * Supabase, same setup as attribution.e2e.test.ts (skipped unless
 * SUPABASE_E2E_URL and SUPABASE_E2E_SERVICE_ROLE_KEY are set). Covers the
 * source question for unknown chats, the treatment tag, the branch pick
 * and the hand-off to the branch's least busy online CRO.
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

const PHONE_NUMBER_ID = "e2e-pnid-miracle";
let ts = Math.floor(Date.now() / 1000) - 600;

describe.skipIf(!URL_ || !KEY)("Miracle new chat flow (e2e)", () => {
  let db: SupabaseClient;
  let accountId: string;
  let ygkId: string;
  const cro: Record<"busy" | "free" | "offline", string> = { busy: "", free: "", offline: "" };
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

  const tap = (from: string, id: string) =>
    send(from, { type: "interactive", interactive: { type: "list_reply", list_reply: { id, title: id } } });

  async function chat(from: string) {
    const { data: msg } = await db
      .from("messages")
      .select("conversation_id")
      .like("message_id", `wamid.e2e.${from}.%`)
      .limit(1)
      .single();
    const { data: conv } = await db.from("conversations").select("*").eq("id", msg!.conversation_id).single();
    const { data: touch } = await db.from("conversation_touches").select("*").eq("id", conv!.current_touch_id).single();
    const { data: run } = await db
      .from("flow_runs")
      .select("status, current_node_key")
      .eq("conversation_id", conv!.id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return { conv: conv!, touch: touch!, run };
  }

  async function newUser(): Promise<string> {
    const { data, error } = await db.auth.admin.createUser({
      email: `e2e-${crypto.randomUUID()}@ci.test`,
      email_confirm: true,
    });
    if (error) throw error;
    return data.user.id;
  }

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = URL_;
    process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;
    db = createClient(URL_!, KEY!, { auth: { persistSession: false } });

    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ messages: [{ id: `wamid.out.${crypto.randomUUID()}` }] }), { status: 200 });
      }
      return realFetch(input, init);
    });

    const ownerId = await newUser();
    const { data: profile } = await db.from("profiles").select("account_id").eq("user_id", ownerId).single();
    accountId = profile!.account_id;

    const { encrypt } = await import("@/lib/whatsapp/encryption");
    await db.from("whatsapp_config").delete().eq("phone_number_id", PHONE_NUMBER_ID);
    const cfg = await db.from("whatsapp_config").insert({
      user_id: ownerId,
      account_id: accountId,
      phone_number_id: PHONE_NUMBER_ID,
      access_token: encrypt("e2e-token"),
      status: "connected",
      registered_at: new Date().toISOString(),
      mirror_inbound_media: false,
    });
    if (cfg.error) throw cfg.error;

    const { data: branches, error: bErr } = await db
      .from("branches")
      .insert([
        { account_id: accountId, name: "Miracle Yogjakarta", code: "ygk" },
        { account_id: accountId, name: "Balikpapan", code: "BPN" },
      ])
      .select("id, code");
    if (bErr) throw bErr;
    ygkId = branches!.find((b) => b.code === "ygk")!.id;
    const bpnId = branches!.find((b) => b.code === "BPN")!.id;

    // Three CROs in Yogyakarta: one online with an open chat, one online
    // with none, one offline with none. The second must get the chat.
    for (const k of ["busy", "free", "offline"] as const) {
      cro[k] = await newUser();
      const moved = await db.from("profiles").update({ account_id: accountId, account_role: "agent" }).eq("user_id", cro[k]);
      if (moved.error) throw moved.error;
      const m = await db.from("branch_members").insert({ account_id: accountId, user_id: cro[k], branch_id: ygkId });
      if (m.error) throw m.error;
    }
    const now = new Date().toISOString();
    const p = await db.from("member_presence").upsert([
      { user_id: cro.busy, account_id: accountId, status: "online", last_seen_at: now },
      { user_id: cro.free, account_id: accountId, status: "online", last_seen_at: now },
    ]);
    if (p.error) throw p.error;
    const { data: other } = await db
      .from("contacts")
      .insert({ account_id: accountId, user_id: ownerId, phone: "15550009999", name: "Other" })
      .select("id")
      .single();
    const busyChat = await db
      .from("conversations")
      .insert({ account_id: accountId, user_id: ownerId, contact_id: other!.id, status: "open", assigned_agent_id: cro.busy });
    if (busyChat.error) throw busyChat.error;

    const code = await db
      .from("campaign_codes")
      .insert({ account_id: accountId, code: "PROMO-BPN2", channel: "google", branch_id: bpnId });
    if (code.error) throw code.error;

    const { getFlowTemplate } = await import("@/lib/flows/templates");
    const tpl = getFlowTemplate("miracle_new_chat")!;
    const { data: flow, error: flowErr } = await db
      .from("flows")
      .insert({
        user_id: ownerId,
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

  it("unknown chat: source → treatment tag → branch → least busy online CRO", async () => {
    const from = "15550000201";
    await send(from, { type: "text", text: { body: "Halo" } });
    expect((await chat(from)).run).toEqual({ status: "active", current_node_key: "ask_source" });

    await tap(from, "source:tiktok");
    let c = await chat(from);
    expect(c.touch).toMatchObject({ source_level: "self_reported", source_channel: "tiktok" });
    expect(c.run!.current_node_key).toBe("ask_treatment");

    await tap(from, "tag:Minat: Acne & facial");
    c = await chat(from);
    expect(c.run!.current_node_key).toBe("ask_region");
    const { data: tags } = await db
      .from("contact_tags")
      .select("tags(name)")
      .eq("contact_id", c.conv.contact_id);
    expect(tags).toEqual([{ tags: { name: "Minat: Acne & facial" } }]);

    await send(from, { type: "interactive", interactive: { type: "button_reply", button_reply: { id: "region:other", title: "Kota lain" } } });
    expect((await chat(from)).run!.current_node_key).toBe("ask_branch_other");

    await tap(from, "branch:ygk");
    c = await chat(from);
    expect(c.run!.status).toBe("handed_off");
    expect(c.conv).toMatchObject({ branch_id: ygkId, assigned_agent_id: cro.free, status: "pending" });
    expect(c.touch.branch_id).toBe(ygkId);
    const { data: contact } = await db.from("contacts").select("home_branch_id").eq("id", c.conv.contact_id).single();
    expect(contact!.home_branch_id).toBe(ygkId);
  }, 60_000);

  it("code chat with a branch skips the source and branch questions", async () => {
    const from = "15550000202";
    await send(from, { type: "text", text: { body: "Halo kak, kode PROMO-BPN2" } });
    let c = await chat(from);
    expect(c.touch.source_level).toBe("code");
    expect(c.run!.current_node_key).toBe("ask_treatment");

    await tap(from, "tag:Minat: Skin booster");
    c = await chat(from);
    // The code's branch has no CRO yet: handed off unassigned, branch kept.
    expect(c.run!.status).toBe("handed_off");
    expect(c.conv.branch_id).not.toBeNull();
    expect(c.conv.assigned_agent_id).toBeNull();
  }, 60_000);
});
