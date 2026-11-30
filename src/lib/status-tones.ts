// Shared semantic status tones. The class strings reference the `tone-*` and
// `owner-*` tokens from src/styles/status-tones.css, which already switch value
// in dark mode, so no `dark:` pair is needed at call sites.

export type StatusTone = "success" | "warning" | "info" | "danger" | "neutral";

export type StatusToneClasses = {
  /** Small filled indicator. */
  dot: string;
  /** Foreground-only text color. */
  text: string;
  /** Tinted pill background, text and inset ring. */
  pill: string;
  /** Tinted badge background, text and ring color (no ring width). */
  badge: string;
  /** SVG stroke color. */
  stroke: string;
};

export const STATUS_TONES: Record<StatusTone, StatusToneClasses> = {
  success: {
    dot: "bg-tone-success",
    text: "text-tone-success-fg",
    pill: "bg-tone-success/10 text-tone-success-fg ring-1 ring-inset ring-tone-success/25",
    badge: "bg-tone-success/12 text-tone-success-fg ring-tone-success/25",
    stroke: "stroke-tone-success/60",
  },
  warning: {
    dot: "bg-tone-warning",
    text: "text-tone-warning-fg",
    pill: "bg-tone-warning/10 text-tone-warning-fg ring-1 ring-inset ring-tone-warning/25",
    badge: "bg-tone-warning/12 text-tone-warning-fg ring-tone-warning/25",
    stroke: "stroke-tone-warning/60",
  },
  info: {
    dot: "bg-tone-info",
    text: "text-tone-info-fg",
    pill: "bg-tone-info/10 text-tone-info-fg ring-1 ring-inset ring-tone-info/25",
    badge: "bg-tone-info/12 text-tone-info-fg ring-tone-info/25",
    stroke: "stroke-tone-info/60",
  },
  danger: {
    dot: "bg-tone-danger",
    text: "text-tone-danger-fg",
    pill: "bg-tone-danger/10 text-tone-danger-fg ring-1 ring-inset ring-tone-danger/25",
    badge: "bg-tone-danger/12 text-tone-danger-fg ring-tone-danger/25",
    stroke: "stroke-tone-danger/60",
  },
  neutral: {
    dot: "bg-muted-foreground/55",
    text: "text-muted-foreground",
    pill: "bg-secondary/80 text-foreground/80 ring-1 ring-inset ring-border/80",
    badge: "bg-secondary/80 text-foreground/80 ring-border/80",
    stroke: "stroke-muted-foreground/50",
  },
};

export function statusTone(tone: StatusTone): StatusToneClasses {
  return STATUS_TONES[tone];
}

export type OwnerHue = "indigo" | "teal" | "sky" | "violet" | "cyan" | "slate";

export type OwnerHueClasses = Pick<StatusToneClasses, "dot" | "text" | "badge" | "stroke">;

export const OWNER_HUES: Record<OwnerHue, OwnerHueClasses> = {
  indigo: ownerHue("indigo"),
  teal: ownerHue("teal"),
  sky: ownerHue("sky"),
  violet: ownerHue("violet"),
  cyan: ownerHue("cyan"),
  slate: ownerHue("slate"),
};

function ownerHue(hue: OwnerHue): OwnerHueClasses {
  // Tailwind needs full literal class names, so each hue is spelled out below.
  switch (hue) {
    case "indigo":
      return {
        dot: "bg-owner-indigo",
        text: "text-owner-indigo-fg",
        badge: "bg-owner-indigo/14 text-owner-indigo-fg ring-owner-indigo/25",
        stroke: "stroke-owner-indigo/60",
      };
    case "teal":
      return {
        dot: "bg-owner-teal",
        text: "text-owner-teal-fg",
        badge: "bg-owner-teal/14 text-owner-teal-fg ring-owner-teal/25",
        stroke: "stroke-owner-teal/60",
      };
    case "sky":
      return {
        dot: "bg-owner-sky",
        text: "text-owner-sky-fg",
        badge: "bg-owner-sky/14 text-owner-sky-fg ring-owner-sky/25",
        stroke: "stroke-owner-sky/60",
      };
    case "violet":
      return {
        dot: "bg-owner-violet",
        text: "text-owner-violet-fg",
        badge: "bg-owner-violet/14 text-owner-violet-fg ring-owner-violet/25",
        stroke: "stroke-owner-violet/60",
      };
    case "cyan":
      return {
        dot: "bg-owner-cyan",
        text: "text-owner-cyan-fg",
        badge: "bg-owner-cyan/14 text-owner-cyan-fg ring-owner-cyan/25",
        stroke: "stroke-owner-cyan/60",
      };
    case "slate":
      return {
        dot: "bg-owner-slate",
        text: "text-owner-slate-fg",
        badge: "bg-owner-slate/14 text-owner-slate-fg ring-owner-slate/25",
        stroke: "stroke-owner-slate/60",
      };
  }
}
