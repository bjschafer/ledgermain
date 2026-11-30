import { describe, expect, it } from "bun:test";

import { createEmptyDoc, setWitchPatron, setWitchPatronTheme } from "../src/model/doc.js";

function withTheme() {
  return setWitchPatronTheme(setWitchPatron(createEmptyDoc("t"), "celestial_agenda"), "healing");
}

describe("setWitchPatron() / setWitchPatronTheme()", () => {
  it("keeps the theme when the same patron is set again", () => {
    expect(setWitchPatron(withTheme(), "celestial_agenda").build.witchPatronTheme).toBe("healing");
  });

  it("drops the theme when the patron changes or is cleared, since it belonged to that patron", () => {
    expect(setWitchPatron(withTheme(), "fey_gifts").build.witchPatronTheme).toBeUndefined();
    expect(setWitchPatron(withTheme(), null).build.witchPatronTheme).toBeUndefined();
  });

  it("clears the theme when passed null", () => {
    expect(setWitchPatronTheme(withTheme(), null).build.witchPatronTheme).toBeUndefined();
  });
});
