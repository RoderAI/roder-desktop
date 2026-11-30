import { Copy, ExternalLink, PanelRight } from "lucide-react";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { isWebUrl, linkOpenTarget } from "@/lib/link-open-target";
import { cn } from "@/lib/utils";

type LinkOpener = { openInSideBrowser?: (url: string) => void };

const LinkOpenerContext = createContext<LinkOpener>({});

/** Lets transcript links open in the in-app browser panel. Without it, links open in the default browser. */
export function LinkOpenerProvider({
  openInSideBrowser,
  children,
}: LinkOpener & { children?: ReactNode }): React.JSX.Element {
  return <LinkOpenerContext value={{ openInSideBrowser }}>{children}</LinkOpenerContext>;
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
  ...props
}: MarkdownLinkProps): React.JSX.Element {
  const { openInSideBrowser } = useContext(LinkOpenerContext);
  const linkClassName = cn("wrap-anywhere font-medium text-primary underline", className);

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
