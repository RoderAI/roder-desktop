import type * as React from "react";
import { AlertOctagon, CheckCircle2, CircleDashed, CircleDot, Network, XCircle } from "lucide-react";
import {
  computeOwnerInitials,
  defaultStatusLabel,
  formatOwnerDisplayLabel,
  ownerAccent,
  statusDotClass,
  statusPillToneClass,
  type SwarmStatusValue,
} from "@/components/swarm/swarm-ui-format";
import { cn } from "@/lib/utils";
import type { SwarmIssueStatus, SwarmOwnerRole, SwarmOwnerStatus } from "@/types/swarm";

/** Small colored avatar chip that shows owner initials (or an icon) at the 11px type floor. */
export function OwnerInitialsChip({
  badgeClass,
  children,
}: {
  badgeClass: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-sm font-mono text-xs font-semibold tracking-tight ring-1 ring-inset",
        badgeClass,
      )}
    >
      {children}
    </span>
  );
}

export function SwarmStatusDot({
  status,
  className,
}: {
  status: SwarmStatusValue;
  className?: string;
}): React.JSX.Element {
  const isPulsing = status === "running" || status === "in_progress";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        statusDotClass(status),
        isPulsing && "animate-pulse",
        className,
      )}
    />
  );
}

export function SwarmIssueStatusIcon({
  status,
  className,
}: {
  status: SwarmIssueStatus;
  className?: string;
}): React.JSX.Element {
  const shared = cn("size-3.5 shrink-0", className);
  switch (status) {
    case "open":
      return <CircleDashed aria-hidden="true" className={cn(shared, "text-tone-info-fg/85")} />;
    case "in_progress":
      return <CircleDot aria-hidden="true" className={cn(shared, "text-tone-success-fg")} />;
    case "blocked":
      return <AlertOctagon aria-hidden="true" className={cn(shared, "text-tone-warning-fg/85")} />;
    case "completed":
      return <CheckCircle2 aria-hidden="true" className={cn(shared, "text-tone-success-fg/75")} />;
    case "failed":
      return <XCircle aria-hidden="true" className={cn(shared, "text-muted-foreground")} />;
  }
}

export function SwarmStatusPill({
  status,
  label,
  className,
}: {
  status: SwarmStatusValue;
  label?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-sm font-medium whitespace-nowrap",
        statusPillToneClass(status),
        className,
      )}
    >
      <SwarmStatusDot status={status} />
      <span>{label ?? defaultStatusLabel(status)}</span>
    </span>
  );
}

export function SwarmOwnerBadge({
  handle,
  name,
  role,
  status,
  size = "md",
  className,
}: {
  handle: string;
  name: string;
  role: SwarmOwnerRole;
  status?: SwarmOwnerStatus;
  size?: "sm" | "md";
  className?: string;
}): React.JSX.Element {
  const isCoordinator = role === "coordinator";
  const accent = ownerAccent(handle, role);
  const initials = computeOwnerInitials(name, handle);
  const containerClass = size === "sm" ? "size-6 rounded-md text-xs" : "size-8 rounded-lg text-xs";
  const iconClass = size === "sm" ? "size-3" : "size-3.5";
  const dotClass = size === "sm" ? "size-1.5 -right-0.5 -bottom-0.5" : "size-2 -right-0.5 -bottom-0.5";
  const isRunning = status === "running";

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center font-mono font-semibold tracking-tight ring-1 select-none",
        accent.badgeClass,
        containerClass,
        className,
      )}
    >
      {isRunning ? (
        <span
          className={cn(
            "pointer-events-none absolute -inset-0.5 animate-pulse rounded-[inherit] ring-1 ring-tone-success/40",
          )}
        />
      ) : null}
      {isCoordinator ? <Network className={iconClass} /> : initials}
      {status ? (
        <span
          className={cn(
            "absolute rounded-full ring-2 ring-background",
            statusDotClass(status),
            isRunning && "animate-pulse",
            dotClass,
          )}
        />
      ) : null}
    </span>
  );
}

export function SwarmOwnerChip({
  handle,
  name,
  role = "worker",
  onClick,
  title,
  className,
}: {
  handle: string;
  name?: string;
  role?: SwarmOwnerRole;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  className?: string;
}): React.JSX.Element {
  const cleanHandle = handle.replace(/^@+/u, "").trim();
  const displayHandle = `@${cleanHandle || "owner"}`;
  const displayLabel = formatOwnerDisplayLabel(name, cleanHandle);
  const accent = ownerAccent(cleanHandle, role);
  const initials = computeOwnerInitials(displayLabel, cleanHandle);
  const tooltip = title ?? `${displayLabel} (${displayHandle})`;

  const inner = (
    <>
      <OwnerInitialsChip badgeClass={accent.badgeClass}>
        {role === "coordinator" ? <Network className="size-3" /> : initials}
      </OwnerInitialsChip>
      <span className="truncate text-foreground/90">{displayLabel}</span>
    </>
  );

  const sharedClass = cn(
    "inline-flex h-6 min-w-0 max-w-44 shrink-0 items-center gap-1.5 rounded-md bg-secondary/55 pl-0.5 pr-2 text-sm font-medium text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    className,
  );

  if (onClick) {
    return (
      <button
        type="button"
        title={tooltip}
        onClick={onClick}
        className={cn(
          sharedClass,
          "outline-none transition-colors hover:bg-accent/70 hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        {inner}
      </button>
    );
  }

  return (
    <span title={tooltip} className={sharedClass}>
      {inner}
    </span>
  );
}

export function SwarmMetaChip({
  children,
  mono,
  className,
}: {
  children: React.ReactNode;
  mono?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-muted/40 px-1.5 py-0.5 text-sm font-medium text-muted-foreground",
        mono && "font-mono",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SwarmEmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl bg-muted/30 px-4 py-8 text-center ring-1 ring-border/70">
      {icon ? (
        <div
          aria-hidden="true"
          className="mb-2.5 flex size-9 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/70 [&_svg]:size-4"
        >
          {icon}
        </div>
      ) : null}
      <p className="text-base font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-sm font-normal text-muted-foreground">{description}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}
