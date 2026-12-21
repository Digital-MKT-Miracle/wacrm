import { describe, expect, it } from "vitest";
import { pickBranchAgent } from "./branch-routing";

describe("pickBranchAgent", () => {
  it("prefers an online CRO even with more open chats", () => {
    expect(
      pickBranchAgent([
        { user_id: "a", online: false, open_chats: 0 },
        { user_id: "b", online: true, open_chats: 5 },
      ]),
    ).toBe("b");
  });

  it("picks the fewest open chats among equally available CROs", () => {
    expect(
      pickBranchAgent([
        { user_id: "a", online: true, open_chats: 3 },
        { user_id: "b", online: true, open_chats: 1 },
        { user_id: "c", online: false, open_chats: 0 },
      ]),
    ).toBe("b");
  });

  it("returns null when the branch has nobody", () => {
    expect(pickBranchAgent([])).toBeNull();
  });
});
