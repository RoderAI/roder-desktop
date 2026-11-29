import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ProviderLogo } from "../src/components/provider-logo";
import { modelLogoProvider } from "../src/lib/model-logo-provider";

function renderLogo(provider: string): string {
  return renderToStaticMarkup(React.createElement(ProviderLogo, { provider }));
}

test("renders the Antigravity SVG brandmark instead of an AG monogram", () => {
  const html = renderLogo("antigravity");
  expect(html).toContain('title="Antigravity"');
  expect(html).toContain("<svg");
  expect(html).not.toContain(">AG<");
});

test("resolves google-antigravity to Antigravity without breaking Google Gemini", () => {
  const antigravityHtml = renderLogo("google-antigravity");
  expect(antigravityHtml).toContain('title="Antigravity"');
  expect(antigravityHtml).toContain("<svg");

  const geminiHtml = renderLogo("google-gemini");
  expect(geminiHtml).toContain('title="Gemini"');
  expect(geminiHtml).toContain("<svg");

  const googleHtml = renderLogo("google");
  expect(googleHtml).toContain('title="Gemini"');
  expect(googleHtml).toContain("<svg");
});

test("resolves Gemini models to the Gemini logo regardless of host provider", () => {
  expect(
    modelLogoProvider({
      id: "gemini-3.1-pro",
      name: "Gemini 3.1 Pro",
      modelProvider: "antigravity",
    }),
  ).toBe("gemini");

  expect(
    modelLogoProvider({
      id: "MODEL_PLACEHOLDER_M37",
      name: "Gemini 4 Neon",
      modelProvider: "antigravity",
    }),
  ).toBe("gemini");

  expect(
    modelLogoProvider({
      id: "MODEL_GEMINI_3_FLASH",
      name: "Flash",
      modelProvider: "antigravity",
    }),
  ).toBe("gemini");

  expect(
    modelLogoProvider({
      id: "google/gemini-2.5-pro",
      name: "Google: Gemini 2.5 Pro",
      modelProvider: "openrouter",
    }),
  ).toBe("gemini");

  expect(
    modelLogoProvider({
      id: "antigravity-default",
      name: "Antigravity Auto",
      modelProvider: "antigravity",
    }),
  ).toBe("antigravity");

  const html = renderLogo(
    modelLogoProvider({
      id: "gemini-3.1-pro",
      name: "Gemini 3.1 Pro",
      modelProvider: "antigravity",
    }),
  );
  expect(html).toContain('title="Gemini"');
  expect(html).toContain("<svg");
});
