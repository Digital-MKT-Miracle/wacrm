import { describe, expect, it } from "vitest";
import { normalizeCampaignCode, parseBranchLines, toCsv } from "./branches";

describe("parseBranchLines", () => {
  it("parses Qontak-style lines and skips junk and duplicates", () => {
    expect(
      parseBranchLines(
        "Balikpapan (BPN)\n  Kota Kasablanka (jkt-kk)  \nno code here\nSurabaya, SBY-KI\nDup (bpn)\n",
      ),
    ).toEqual([
      { name: "Balikpapan", code: "BPN" },
      { name: "Kota Kasablanka", code: "jkt-kk" },
      { name: "Surabaya", code: "SBY-KI" },
    ]);
  });
});

describe("toCsv", () => {
  it("quotes, escapes and neutralises formulas", () => {
    expect(toCsv([["a,b", 'x"y', "=SUM(1)", null, 3]])).toBe('\uFEFF"a,b","x""y",\'=SUM(1),,3');
  });
});

describe("normalizeCampaignCode", () => {
  it("strips '#', trims and upper-cases", () => {
    expect(normalizeCampaignCode("  #promo-bpn12 ")).toBe("PROMO-BPN12");
    expect(normalizeCampaignCode("##  ig01")).toBe("IG01");
  });
});
