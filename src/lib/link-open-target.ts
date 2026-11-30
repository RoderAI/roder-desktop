export type LinkOpenTarget = "side" | "external";

export function isWebUrl(href: string | undefined): href is string {
  return parseHref(href)?.protocol.match(/^https?:$/u) != null;
}

/** Decides where a clicked transcript link should open, or null when it should not open at all. */
export function linkOpenTarget(
  href: string | undefined,
  options: { sideBrowser: boolean; preferExternal?: boolean },
): LinkOpenTarget | null {
  const url = parseHref(href);
  if (!url) return null;
  if (url.protocol === "mailto:") return "external";
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return options.sideBrowser && !options.preferExternal ? "side" : "external";
}

function parseHref(href: string | undefined): URL | null {
  if (!href) return null;
  try {
    return new URL(href);
  } catch {
    return null;
  }
}
