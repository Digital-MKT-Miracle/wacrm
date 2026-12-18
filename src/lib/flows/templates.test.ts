import { describe, expect, it } from "vitest";
import { listFlowTemplates } from "./templates";
import { validateFlowForActivation } from "./validate";

describe("starter flow templates", () => {
  it.each(listFlowTemplates().map((t) => [t.slug, t] as const))("%s can be activated as cloned", (_slug, t) => {
    const issues = validateFlowForActivation(
      { name: t.name, trigger_type: t.trigger_type, trigger_config: t.trigger_config as Record<string, unknown>, entry_node_id: t.entry_node_id },
      t.nodes as unknown as { node_key: string; node_type: string; config: Record<string, unknown> }[],
    );
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});
