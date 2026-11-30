export type ShortcutModifiers = {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
};

export type KeyboardShortcutEvent = {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export function currentPlatform(): string {
  if (typeof window !== "undefined" && typeof window.roderDesktop?.platform === "string") {
    return window.roderDesktop.platform;
  }
  return "linux";
}

export function isMacPlatform(platform: string | undefined = currentPlatform()): boolean {
  return platform === "darwin";
}

/** Formats a keyboard shortcut label for the active OS (`⌘`/`⌥`/`⇧` on macOS, `Ctrl+`/`Alt+`/`Shift+` elsewhere). */
export function shortcutLabel(
  platform: string | undefined,
  key: string,
  modifiers: ShortcutModifiers = { mod: true },
): string {
  const normalizedKey = key.length === 1 ? key.toUpperCase() : key;
  if (isMacPlatform(platform)) {
    const parts: string[] = [];
    if (modifiers.alt) parts.push("⌥");
    if (modifiers.shift) parts.push("⇧");
    if (modifiers.mod) parts.push("⌘");
    parts.push(normalizedKey);
    return parts.join("");
  }
  const parts: string[] = [];
  if (modifiers.mod) parts.push("Ctrl");
  if (modifiers.alt) parts.push("Alt");
  if (modifiers.shift) parts.push("Shift");
  parts.push(normalizedKey);
  return parts.join("+");
}

export function matchesShortcut(
  event: KeyboardShortcutEvent,
  key: string,
  modifiers: ShortcutModifiers = { mod: true },
  platform: string | undefined = currentPlatform(),
): boolean {
  const mac = isMacPlatform(platform);
  const wantMod = Boolean(modifiers.mod);
  const wantShift = Boolean(modifiers.shift);
  const wantAlt = Boolean(modifiers.alt);
  const modPressed = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (modPressed !== wantMod) {
    return false;
  }
  if (!wantMod && (event.metaKey || event.ctrlKey)) {
    return false;
  }
  if (event.shiftKey !== wantShift || event.altKey !== wantAlt) {
    return false;
  }
  const target = key.toLowerCase();
  if (event.key.toLowerCase() === target) {
    return true;
  }
  if (target.length === 1 && /^[a-z]$/u.test(target) && event.code === `Key${target.toUpperCase()}`) {
    return true;
  }
  return false;
}
