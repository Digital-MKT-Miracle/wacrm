import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeDb } from "./fake-db.test-helper";
import { isNewUnknownTouch, saveSelfReportedSource } from "./source-question";

function setup(level: string, firstInboundAt: string | null, messageAt = "2026-12-18T03:00:00Z") {
  const tables = {
    conversations: [{ id: "cv-1", current_touch_id: "t-1" }],
    conversation_touches: [
      { id: "t-1", source_level: level, source_channel: null, first_inbound_at: firstInboundAt },
    ],
    messages: [{ conversation_id: "cv-1", message_id: "wamid.1", created_at: messageAt }],
  };
  return { tables, db: createFakeDb(tables) as unknown as SupabaseClient };
}

describe("isNewUnknownTouch", () => {
  it("is true for the message that opened an unknown touch", async () => {
    const { db } = setup("unknown", "2026-12-18T03:00:00+00:00");
    expect(await isNewUnknownTouch(db, "cv-1", "wamid.1")).toBe(true);
  });

  it("is false for a later message on the same touch", async () => {
    const { db } = setup("unknown", "2026-12-17T03:00:00+00:00");
    expect(await isNewUnknownTouch(db, "cv-1", "wamid.1")).toBe(false);
  });

  it("is false when the touch already has a source", async () => {
    const { db } = setup("code", "2026-12-18T03:00:00+00:00");
    expect(await isNewUnknownTouch(db, "cv-1", "wamid.1")).toBe(false);
  });
});

describe("saveSelfReportedSource", () => {
  it("saves the channel on an unknown touch", async () => {
    const { db, tables } = setup("unknown", null);
    expect(await saveSelfReportedSource(db, "cv-1", "source:tiktok")).toBe(true);
    expect(tables.conversation_touches[0]).toMatchObject({
      source_level: "self_reported",
      source_channel: "tiktok",
    });
  });

  it("never overwrites a touch whose source is known", async () => {
    const { db, tables } = setup("meta_referral", null);
    expect(await saveSelfReportedSource(db, "cv-1", "source:tiktok")).toBe(false);
    expect(tables.conversation_touches[0].source_level).toBe("meta_referral");
  });

  it("ignores reply ids that are not source answers", async () => {
    const { db, tables } = setup("unknown", null);
    expect(await saveSelfReportedSource(db, "cv-1", "hours")).toBe(false);
    expect(tables.conversation_touches[0].source_level).toBe("unknown");
  });
});
