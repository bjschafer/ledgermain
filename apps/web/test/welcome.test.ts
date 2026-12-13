import { describe, expect, it } from "bun:test";

import { shouldShowWelcome } from "../src/model/welcome.js";

describe("shouldShowWelcome()", () => {
  const base = { firstVisit: true, dismissed: false, hash: "" };

  it("welcomes a first visit with a bare URL", () => {
    expect(shouldShowWelcome(base)).toBe(true);
  });

  it("never welcomes a returning browser", () => {
    expect(shouldShowWelcome({ ...base, firstVisit: false })).toBe(false);
  });

  it("stays hidden once answered", () => {
    expect(shouldShowWelcome({ ...base, dismissed: true })).toBe(false);
  });

  it("leaves deep links and sign-in returns alone", () => {
    expect(shouldShowWelcome({ ...base, hash: "#/play/play-hp" })).toBe(false);
    expect(shouldShowWelcome({ ...base, hash: "#session=abc" })).toBe(false);
  });
});
