import { Copy, ExternalLink, FileCode2, PanelRight } from "lucide-react";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { isWebUrl, linkOpenTarget } from "@/lib/link-open-target";
import { cn } from "@/lib/utils";

export const RODER_OPEN_FILE_PANEL_EVENT = "roder:open-file-panel";
const INTERNAL_FILE_LINK_ORIGIN = "https://roder.local";
const INTERNAL_FILE_LINK_PATHNAME = "/__roder_file__";

export type OpenFilePanelEventDetail = {
  path: string;
  line?: number;
  endLine?: number;
};

export type ParsedFileLinkTarget = OpenFilePanelEventDetail & {
  displayTitle: string;
};

export type PendingOpenFileIntent = OpenFilePanelEventDetail & {
  id: number;
};

type LinkOpener = { openInSideBrowser?: (url: string) => void };

const LinkOpenerContext = createContext<LinkOpener>({});

let pendingOpenFileIntentSeq = 0;
let latestPendingOpenFileIntent: PendingOpenFileIntent | null = null;

/** Lets transcript links open in the in-app browser panel. Without it, links open in the default browser. */
export function LinkOpenerProvider({
  openInSideBrowser,
  children,
}: LinkOpener & { children?: ReactNode }): React.JSX.Element {
  return <LinkOpenerContext value={{ openInSideBrowser }}>{children}</LinkOpenerContext>;
}

export function dispatchOpenFilePanel(target: OpenFilePanelEventDetail): PendingOpenFileIntent {
  const detail: OpenFilePanelEventDetail = {
    path: target.path,
    ...(target.line !== undefined ? { line: target.line } : {}),
    ...(target.endLine !== undefined ? { endLine: target.endLine } : {}),
  };
  const intent: PendingOpenFileIntent = {
    id: (pendingOpenFileIntentSeq += 1),
    ...detail,
  };
  latestPendingOpenFileIntent = intent;
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<OpenFilePanelEventDetail>(RODER_OPEN_FILE_PANEL_EVENT, { detail }));
  }
  return intent;
}

export function peekPendingOpenFileIntent(): PendingOpenFileIntent | null {
  return latestPendingOpenFileIntent;
}

export function consumePendingOpenFileIntent(expectedId?: number): PendingOpenFileIntent | null {
  const current = latestPendingOpenFileIntent;
  if (!current) {
    return null;
  }
  if (expectedId !== undefined && current.id !== expectedId) {
    return null;
  }
  latestPendingOpenFileIntent = null;
  return current;
}

export function clearPendingOpenFileIntent(): void {
  latestPendingOpenFileIntent = null;
}

export function encodeInternalFileLinkHref(target: ParsedFileLinkTarget): string {
  const params = new URLSearchParams();
  params.set("path", target.path);
  if (target.line !== undefined) {
    params.set("line", String(target.line));
  }
  if (target.endLine !== undefined) {
    params.set("endLine", String(target.endLine));
  }
  params.set("title", target.displayTitle);
  return `${INTERNAL_FILE_LINK_ORIGIN}${INTERNAL_FILE_LINK_PATHNAME}?${params.toString()}`;
}

export function parseFileLinkTarget(href: string | undefined): ParsedFileLinkTarget | null {
  if (!href) {
    return null;
  }
  const trimmed = href.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith(`${INTERNAL_FILE_LINK_ORIGIN}${INTERNAL_FILE_LINK_PATHNAME}`)) {
    return parseInternalFileLinkHref(trimmed);
  }

  if (/^file:/iu.test(trimmed)) {
    return parseFileUrl(trimmed);
  }

  return parseWorkspacePathLink(trimmed);
}

export function parseInlineCodeFileReference(text: string): ParsedFileLinkTarget | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/u.test(trimmed)) {
    return null;
  }
  const parsed = parseWorkspacePathLink(trimmed);
  if (!parsed || parsed.line === undefined) {
    return null;
  }
  if (!hasPlausibleFileExtension(parsed.path)) {
    return null;
  }
  return parsed;
}

function parseInternalFileLinkHref(href: string): ParsedFileLinkTarget | null {
  try {
    const parsed = new URL(href);
    if (parsed.origin !== INTERNAL_FILE_LINK_ORIGIN || parsed.pathname !== INTERNAL_FILE_LINK_PATHNAME) {
      return null;
    }
    const path = parsed.searchParams.get("path");
    if (!path) {
      return null;
    }
    const line = parsePositiveInt(parsed.searchParams.get("line"));
    const rawEndLine = parsePositiveInt(parsed.searchParams.get("endLine"));
    const endLine = line !== undefined && rawEndLine !== undefined && rawEndLine >= line ? rawEndLine : undefined;
    const displayTitle = parsed.searchParams.get("title") || formatDisplayTitle(path, line, endLine);
    return {
      path,
      ...(line !== undefined ? { line } : {}),
      ...(endLine !== undefined ? { endLine } : {}),
      displayTitle,
    };
  } catch {
    return null;
  }
}

function parseFileUrl(href: string): ParsedFileLinkTarget | null {
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== "file:") {
      return null;
    }
    let decodedPath = decodeURIComponent(parsed.pathname);
    if (/^\/[a-zA-Z]:\//u.test(decodedPath)) {
      decodedPath = decodedPath.slice(1);
    }
    const rawHash = parsed.hash.replace(/^#/u, "");
    const hashRange = parseLineHash(rawHash);
    const colonSplit = splitTrailingLineSuffix(decodedPath);
    const cleanPath = colonSplit ? colonSplit.path : decodedPath;
    if (!cleanPath) {
      return null;
    }
    const range = hashRange ?? (colonSplit ? { line: colonSplit.line, endLine: colonSplit.endLine } : null);
    const displayTitle = rawHash
      ? `${cleanPath}#${rawHash}`
      : formatDisplayTitle(cleanPath, range?.line, range?.endLine);
    return {
      path: cleanPath,
      ...(range?.line !== undefined ? { line: range.line } : {}),
      ...(range?.endLine !== undefined ? { endLine: range.endLine } : {}),
      displayTitle,
    };
  } catch {
    return null;
  }
}

function parseWorkspacePathLink(raw: string): ParsedFileLinkTarget | null {
  if (raw.startsWith("#") || raw.startsWith("//") || /\s/u.test(raw)) {
    return null;
  }
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/u.exec(raw);
  if (schemeMatch) {
    const scheme = schemeMatch[1];
    const isWindowsDrive = scheme.length === 1 && /^[a-zA-Z]:[\\/]/u.test(raw);
    const isFilenameWithLine = scheme.includes(".") && /^[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]{1,10}:\d+/u.test(raw);
    if (!isWindowsDrive && !isFilenameWithLine) {
      return null;
    }
  }

  let pathPart = raw;
  let hashRange: { line: number; endLine?: number } | null = null;
  let rawHash = "";
  const hashIndex = raw.indexOf("#");
  if (hashIndex !== -1) {
    pathPart = raw.slice(0, hashIndex);
    rawHash = raw.slice(hashIndex + 1);
    hashRange = parseLineHash(rawHash);
    if (!hashRange) {
      return null;
    }
  }

  const colonSplit = splitTrailingLineSuffix(pathPart);
  const cleanPath = colonSplit ? colonSplit.path : pathPart;
  if (!cleanPath || cleanPath.endsWith("/")) {
    return null;
  }

  const range = hashRange ?? (colonSplit ? { line: colonSplit.line, endLine: colonSplit.endLine } : null);
  const looksLikePath = cleanPath.includes("/") || hasPlausibleFileExtension(cleanPath);
  if (!looksLikePath) {
    return null;
  }

  const displayTitle = rawHash ? `${cleanPath}#${rawHash}` : formatDisplayTitle(cleanPath, range?.line, range?.endLine);
  return {
    path: cleanPath,
    ...(range?.line !== undefined ? { line: range.line } : {}),
    ...(range?.endLine !== undefined ? { endLine: range.endLine } : {}),
    displayTitle,
  };
}

function parseLineHash(rawHash: string): { line: number; endLine?: number } | null {
  if (!rawHash) {
    return null;
  }
  const match = /^L?(\d+)(?:-L?(\d+))?$/iu.exec(rawHash);
  if (!match) {
    return null;
  }
  const line = parsePositiveInt(match[1]);
  if (line === undefined) {
    return null;
  }
  const rawEndLine = parsePositiveInt(match[2]);
  const endLine = rawEndLine !== undefined && rawEndLine >= line ? rawEndLine : undefined;
  return { line, ...(endLine !== undefined ? { endLine } : {}) };
}

function splitTrailingLineSuffix(path: string): { path: string; line: number; endLine?: number } | null {
  const rangeMatch = /^(.*):(\d+)-(\d+)$/u.exec(path);
  if (rangeMatch && rangeMatch[1]) {
    const line = parsePositiveInt(rangeMatch[2]);
    const rawEnd = parsePositiveInt(rangeMatch[3]);
    if (line !== undefined) {
      const endLine = rawEnd !== undefined && rawEnd >= line ? rawEnd : undefined;
      return { path: rangeMatch[1], line, ...(endLine !== undefined ? { endLine } : {}) };
    }
  }

  const lineColMatch = /^(.*):(\d+):(\d+)$/u.exec(path);
  if (lineColMatch && lineColMatch[1]) {
    const line = parsePositiveInt(lineColMatch[2]);
    if (line !== undefined) {
      return { path: lineColMatch[1], line };
    }
  }

  const lineMatch = /^(.*):(\d+)$/u.exec(path);
  if (lineMatch && lineMatch[1]) {
    const line = parsePositiveInt(lineMatch[2]);
    if (line !== undefined) {
      return { path: lineMatch[1], line };
    }
  }

  return null;
}

function parsePositiveInt(value: string | null | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function hasPlausibleFileExtension(path: string): boolean {
  const basename = path.split(/[\\/]/u).pop() ?? "";
  return /^[^/\\]+\.[a-zA-Z][a-zA-Z0-9]{0,9}$/u.test(basename);
}

function formatDisplayTitle(path: string, line?: number, endLine?: number): string {
  if (line === undefined) {
    return path;
  }
  if (endLine !== undefined && endLine > line) {
    return `${path}:${line}-${endLine}`;
  }
  return `${path}:${line}`;
}

function openInDefaultBrowser(url: string): void {
  void window.roderDesktop.openExternal(url).catch(() => undefined);
}

type MarkdownLinkProps = ComponentProps<"a"> & { node?: unknown };

export function MarkdownLink({
  href,
  children,
  className,
  node: _node,
  title,
  ...props
}: MarkdownLinkProps): React.JSX.Element {
  const { openInSideBrowser } = useContext(LinkOpenerContext);
  const linkClassName = cn("wrap-anywhere font-medium text-primary underline", className);

  const fileTarget = parseFileLinkTarget(href);
  if (fileTarget) {
    const resolvedTitle = title || fileTarget.displayTitle;
    return (
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Open ${resolvedTitle} in Files panel`}
              className={cn(
                "inline cursor-pointer rounded-sm text-left underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                linkClassName,
              )}
              data-file-link="true"
              data-file-link-path={fileTarget.path}
              data-file-link-line={fileTarget.line}
              data-file-link-end-line={fileTarget.endLine}
              title={resolvedTitle}
              onClick={(event) => {
                event.preventDefault();
                dispatchOpenFilePanel(fileTarget);
              }}
            />
          }
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent className="min-w-52">
          <ContextMenuItem onSelect={() => dispatchOpenFilePanel(fileTarget)}>
            <FileCode2 className="size-4 shrink-0" />
            <span>Open in Files panel</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(resolvedTitle)}>
            <Copy className="size-4 shrink-0" />
            <span>Copy file path</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  }

  if (!linkOpenTarget(href, { sideBrowser: false })) {
    return (
      <span className={linkClassName} data-incomplete={href === "streamdown:incomplete-link" || undefined}>
        {children}
      </span>
    );
  }

  const url = href!;
  const sideBrowserAvailable = Boolean(openInSideBrowser) && isWebUrl(url);

  function open(preferExternal: boolean): void {
    const target = linkOpenTarget(url, { sideBrowser: sideBrowserAvailable, preferExternal });
    if (target === "side") openInSideBrowser?.(url);
    else if (target === "external") openInDefaultBrowser(url);
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <a
            {...props}
            href={url}
            rel="noreferrer"
            className={linkClassName}
            data-streamdown="link"
            title={sideBrowserAvailable ? `${url}\nRight-click for more options` : url}
            onClick={(event) => {
              event.preventDefault();
              open(event.metaKey || event.ctrlKey || event.shiftKey);
            }}
            onAuxClick={(event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              open(true);
            }}
          />
        }
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-52">
        {sideBrowserAvailable && (
          <ContextMenuItem onSelect={() => openInSideBrowser?.(url)}>
            <PanelRight className="size-4 shrink-0" />
            <span>Open in side browser</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => openInDefaultBrowser(url)}>
          <ExternalLink className="size-4 shrink-0" />
          <span>Open in default browser</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(url)}>
          <Copy className="size-4 shrink-0" />
          <span>Copy link</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
