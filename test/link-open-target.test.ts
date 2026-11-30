import { describe, expect, it } from "vitest";
import { linkOpenTarget } from "../src/lib/link-open-target";

describe("linkOpenTarget", () => {
  it("opens web links in the side browser when it is available", () => {
    expect(linkOpenTarget("https://example.com/docs", { sideBrowser: true })).toBe("side");
    expect(linkOpenTarget("http://127.0.0.1:6006/?path=/story/x", { sideBrowser: true })).toBe("side");
  });

  it("falls back to the default browser without a side browser", () => {
    expect(linkOpenTarget("https://example.com", { sideBrowser: false })).toBe("external");
  });

  it("opens in the default browser on modifier-click", () => {
    expect(linkOpenTarget("https://example.com", { sideBrowser: true, preferExternal: true })).toBe("external");
  });

  it("hands mailto links to the system", () => {
    expect(linkOpenTarget("mailto:team@example.com", { sideBrowser: true })).toBe("external");
  });

  it("ignores unsupported, incomplete, and malformed links", () => {
    expect(linkOpenTarget("javascript:alert(1)", { sideBrowser: true })).toBeNull();
    expect(linkOpenTarget("streamdown:incomplete-link", { sideBrowser: true })).toBeNull();
    expect(linkOpenTarget("not a url", { sideBrowser: true })).toBeNull();
    expect(linkOpenTarget(undefined, { sideBrowser: true })).toBeNull();
  });
});
