import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { Button } from "../src/components/ui/button";

afterEach(() => {
  vi.restoreAllMocks();
});

test("Button asChild with an anchor defaults nativeButton to false without Base UI warnings", () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  const html = renderToStaticMarkup(
    React.createElement(
      Button,
      { asChild: true },
      React.createElement("a", { href: "#/settings/computer-use" }, "Manage"),
    ),
  );

  expect(html).toContain("<a ");
  expect(html).toContain('href="#/settings/computer-use"');
  expect(html).toContain('role="button"');
  expect(html).toContain("Manage</a>");
  expect(errorSpy).not.toHaveBeenCalled();
  expect(warnSpy).not.toHaveBeenCalled();
});

test("Button render prop with an anchor defaults nativeButton to false without Base UI warnings", () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  const html = renderToStaticMarkup(
    React.createElement(Button, { render: React.createElement("a", { href: "#/settings/computer-use" }) }, "Manage"),
  );

  expect(html).toContain("<a ");
  expect(html).toContain('role="button"');
  expect(errorSpy).not.toHaveBeenCalled();
  expect(warnSpy).not.toHaveBeenCalled();
});

test("Button asChild with a native button keeps nativeButton true", () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  const html = renderToStaticMarkup(
    React.createElement(Button, { asChild: true }, React.createElement("button", { type: "submit" }, "Save")),
  );

  expect(html).toContain("<button ");
  expect(html).toContain('type="submit"');
  expect(html).not.toContain('role="button"');
  expect(errorSpy).not.toHaveBeenCalled();
  expect(warnSpy).not.toHaveBeenCalled();
});

test("plain Button still renders a native button element", () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  const html = renderToStaticMarkup(React.createElement(Button, null, "Click"));

  expect(html).toContain("<button ");
  expect(html).toContain("Click</button>");
  expect(html).not.toContain('role="button"');
  expect(errorSpy).not.toHaveBeenCalled();
  expect(warnSpy).not.toHaveBeenCalled();
});
