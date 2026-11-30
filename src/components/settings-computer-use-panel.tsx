import { ChevronLeft, Globe, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FullDiskAccessCard } from "@/components/full-disk-access-card";
import { MacComputerUsePermissionCard } from "@/components/macos-computer-use-permissions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatIpcError } from "@/lib/ipc-error";
import {
  approvalToChromeMode,
  extractComputerUsePolicy,
  hydrateOrFlushComputerUsePolicy,
  isChromeDisconnectedError,
  syncComputerUseMode,
  syncComputerUsePolicy,
  useComputerUseStore,
  type ComputerUseDomainList,
  type ComputerUsePermission,
  type ComputerUsePermissionKey,
} from "@/stores/computer-use-store";
import type { ChromeBridgeStatus } from "@/types/roder";
import { cn } from "@/lib/utils";

// Live enablement state from roder's `chrome/status` (separate from the local
// bridge connection state exposed via `chromeBridge*`). `connected` mirrors the
// bridge `clientCount`/`running` state; `enabled` is the roder-side toggle.
export type ChromeStatus = {
  connected: boolean;
  clientCount: number;
  enabled: boolean;
  mode?: "observe" | "assist" | "control";
  lastError?: string | null;
};

const defaultChromeStatus: ChromeStatus = {
  connected: false,
  clientCount: 0,
  enabled: false,
};

export function resolveChromeToggleEnabled(input: {
  connected: boolean;
  engineEnabled: boolean;
  userEnabled: boolean;
}): boolean {
  // roder defaults `enabled: true` even when the extension was never paired, so
  // an unpaired toggle only reads ON after the user explicitly turned it on.
  return input.connected ? input.engineEnabled : input.userEnabled && input.engineEnabled;
}

export function shouldDisableUnpairedChrome(status: ChromeStatus, userEnabled: boolean): boolean {
  return !status.connected && !userEnabled && status.enabled;
}

function parseChromeStatus(value: unknown): ChromeStatus {
  const record = (value ?? {}) as Record<string, unknown>;
  return {
    connected: Boolean(record.connected),
    clientCount: typeof record.clientCount === "number" ? record.clientCount : 0,
    enabled: Boolean(record.enabled),
    mode: record.mode as ChromeStatus["mode"],
    lastError: typeof record.lastError === "string" ? record.lastError : null,
  };
}

type PanelView = "overview" | "chrome";

export function SettingsComputerUsePanel(): React.JSX.Element {
  // Both screens live inside this panel and switch with local state — there is
  // no settings sub-route in this codebase, so "Manage" / "Back" flip the view.
  const [view, setView] = useState<PanelView>("overview");
  const [bridge, setBridge] = useState<ChromeBridgeStatus | null>(null);
  const [chrome, setChrome] = useState<ChromeStatus>(defaultChromeStatus);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncingPolicy, setSyncingPolicy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasConnectedRef = useRef(false);
  const lastFailedActionRef = useRef<(() => Promise<void>) | null>(null);

  const chromeEnabled = useComputerUseStore((state) => state.chromeEnabled);
  const setChromeEnabled = useComputerUseStore((state) => state.setChromeEnabled);

  async function refreshChrome(syncUnpaired = false): Promise<void> {
    try {
      const parsed = parseChromeStatus(await window.roderDesktop.request("chrome/status"));
      const store = useComputerUseStore.getState();
      if (syncUnpaired && shouldDisableUnpairedChrome(parsed, store.chromeEnabled)) {
        // Align the engine session with the unchecked toggle until the user
        // pairs the extension or turns it on.
        await window.roderDesktop.request("chrome/disable").catch(() => undefined);
        setChrome({ ...parsed, enabled: false });
        return;
      }
      setChrome(parsed);
      const effectiveEnabled = resolveChromeToggleEnabled({
        connected: parsed.connected,
        engineEnabled: parsed.enabled,
        userEnabled: store.chromeEnabled,
      });
      if (parsed.connected || effectiveEnabled) {
        const expectedMode = approvalToChromeMode(store.permissions.approval);
        if (parsed.mode !== expectedMode) {
          await syncComputerUseMode(store.permissions.approval).catch(() => undefined);
        }
      }
    } catch (err) {
      // chrome/status may be unavailable in some builds; fall back to bridge.
      setChrome((prev) => ({ ...prev, lastError: formatIpcError(err) }));
    }
  }

  useEffect(() => {
    let mounted = true;
    void window.roderDesktop
      .chromeBridgeStatus()
      .then((status) => mounted && setBridge(status))
      .catch((err) => mounted && setError(formatIpcError(err)))
      .finally(() => mounted && setLoading(false));
    void refreshChrome(true);
    const off = window.roderDesktop.onChromeBridgeStatus((status) => {
      setBridge(status);
      void refreshChrome();
    });
    return () => {
      mounted = false;
      off();
    };
  }, []);

  // Real connection status: prefer roder's `chrome/status.connected`, fall back
  // to the live bridge running + client count when chrome/status is unavailable.
  const connected = chrome.connected || (bridge?.state === "running" && bridge.clientCount > 0);
  // Keep the switch unchecked while unpaired unless the user explicitly enabled it.
  const enabled = resolveChromeToggleEnabled({
    connected,
    engineEnabled: chrome.enabled,
    userEnabled: chromeEnabled,
  });
  const bridgeRunning = bridge?.state === "running";

  async function runConnectedPolicyHydrateOrFlush(): Promise<void> {
    setSyncingPolicy(true);
    setSyncError(null);
    lastFailedActionRef.current = runConnectedPolicyHydrateOrFlush;
    try {
      await hydrateOrFlushComputerUsePolicy();
      lastFailedActionRef.current = null;
    } catch (err) {
      if (!isChromeDisconnectedError(err)) {
        setSyncError(formatIpcError(err));
      }
    } finally {
      setSyncingPolicy(false);
    }
  }

  // Hydrate remote permissions or automatically flush stored local rules when transitioning to connected.
  useEffect(() => {
    const previouslyConnected = wasConnectedRef.current;
    wasConnectedRef.current = connected;
    if (connected && !previouslyConnected) {
      void runConnectedPolicyHydrateOrFlush();
    } else if (!connected) {
      setSyncError(null);
      lastFailedActionRef.current = null;
    }
  }, [connected]);

  async function syncPolicyChange(extraOrigins: string[] = []): Promise<void> {
    const policy = extractComputerUsePolicy(useComputerUseStore.getState());
    if (!connected) {
      // `chrome/setMode` works host-side even while disconnected; permission updates wait until Chrome connects.
      await syncComputerUseMode(policy.permissions.approval).catch(() => undefined);
      setSyncError(null);
      return;
    }
    setSyncingPolicy(true);
    setSyncError(null);
    const retry = () => syncPolicyChange(extraOrigins);
    lastFailedActionRef.current = retry;
    try {
      await syncComputerUsePolicy(policy, { extraOrigins });
      useComputerUseStore.getState().markSynced();
      lastFailedActionRef.current = null;
    } catch (err) {
      setSyncError(formatIpcError(err));
    } finally {
      setSyncingPolicy(false);
    }
  }

  function handlePermissionChange(key: ComputerUsePermissionKey, value: ComputerUsePermission): void {
    useComputerUseStore.getState().setPermission(key, value);
    if (key === "approval" && !connected) {
      void syncComputerUseMode(value).catch(() => undefined);
      setSyncError(null);
      return;
    }
    if (connected) {
      void syncPolicyChange();
    }
  }

  function handleAddDomain(list: ComputerUseDomainList, domain: string): void {
    useComputerUseStore.getState().addDomain(list, domain);
    if (connected) {
      void syncPolicyChange();
    }
  }

  function handleRemoveDomain(list: ComputerUseDomainList, domain: string): void {
    useComputerUseStore.getState().removeDomain(list, domain);
    if (connected) {
      void syncPolicyChange([domain]);
    }
  }

  function handleRetrySync(): void {
    const action = lastFailedActionRef.current ?? runConnectedPolicyHydrateOrFlush;
    void action();
  }

  async function setEnabled(next: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    setChromeEnabled(next);
    try {
      if (next) {
        const mode = approvalToChromeMode(useComputerUseStore.getState().permissions.approval);
        await window.roderDesktop.request("chrome/enable", { mode });
      } else {
        await window.roderDesktop.request("chrome/disable");
      }
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      await refreshChrome();
      setBusy(false);
    }
  }

  async function reinstall(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      setBridge(await window.roderDesktop.chromeBridgeRestart());
      await window.roderDesktop.chromeBridgeOpenExtensionOptions();
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      await refreshChrome();
      setBusy(false);
    }
  }

  async function removeConfirmed(): Promise<void> {
    setConfirmRemoveOpen(false);
    setBusy(true);
    setError(null);
    setChromeEnabled(false);
    try {
      setBridge(await window.roderDesktop.chromeBridgeStop());
      await window.roderDesktop.request("chrome/disable").catch(() => undefined);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      await refreshChrome();
      setBusy(false);
    }
  }

  if (view === "chrome") {
    return (
      <>
        <ChromeDetailScreen
          connected={connected}
          busy={busy}
          syncingPolicy={syncingPolicy}
          error={error ?? (connected ? (chrome.lastError ?? null) : null)}
          syncError={connected ? syncError : null}
          onBack={() => setView("overview")}
          onReinstall={() => void reinstall()}
          onRemove={() => setConfirmRemoveOpen(true)}
          onPermissionChange={handlePermissionChange}
          onAddDomain={handleAddDomain}
          onRemoveDomain={handleRemoveDomain}
          onRetrySync={handleRetrySync}
        />
        <Dialog open={confirmRemoveOpen} onOpenChange={setConfirmRemoveOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remove Chrome extension connection?</DialogTitle>
              <DialogDescription>
                Remove the Roder Chrome extension connection? You can reconnect it at any time.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setConfirmRemoveOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={busy}
                onClick={() => void removeConfirmed()}
              >
                Remove
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <ComputerUseOverviewScreen
      connected={connected}
      enabled={enabled}
      bridgeRunning={bridgeRunning}
      loading={loading}
      busy={busy}
      error={error}
      onManage={() => setView("chrome")}
      onToggleEnabled={(next) => void setEnabled(next)}
    />
  );
}

export function ComputerUseOverviewScreen({
  connected,
  enabled,
  bridgeRunning,
  loading,
  busy,
  error,
  onManage,
  onToggleEnabled,
}: {
  connected: boolean;
  enabled: boolean;
  bridgeRunning: boolean;
  loading: boolean;
  busy: boolean;
  error: string | null;
  onManage: () => void;
  onToggleEnabled: (next: boolean) => void;
}): React.JSX.Element {
  const allowedDomains = useComputerUseStore((state) => state.allowedDomains);

  const subtitle = loading
    ? "Checking connection…"
    : connected
      ? "Connected to browser extension for additional control"
      : enabled || bridgeRunning
        ? "Extension not paired"
        : "Not connected";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-lg font-medium">Computer use</h1>
        <p className="mt-1 text-base text-muted-foreground">Manage how Roder uses your browser and apps.</p>
      </header>

      {typeof window !== "undefined" && window.roderDesktop?.platform === "darwin" && (
        <section className="space-y-3">
          <h2 className="text-base font-medium">Local macOS permissions</h2>
          <MacComputerUsePermissionCard />
          <FullDiskAccessCard />
        </section>
      )}

      <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
        <header className="border-b border-border px-5 py-3">
          <h2 className="text-base font-medium">Control</h2>
        </header>
        <div className="px-5">
          <div className="flex min-h-14 items-center gap-4 py-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Globe className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-base text-foreground">Google Chrome</div>
              <div className="mt-0.5 flex items-center gap-2 text-base text-muted-foreground">
                <span
                  className={cn(
                    "inline-block size-1.5 rounded-full",
                    connected ? "bg-emerald-500" : "bg-muted-foreground/50",
                  )}
                />
                {subtitle}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="outline" size="sm" onClick={onManage}>
                Manage
              </Button>
              <Switch
                aria-label="Enable Google Chrome computer use"
                checked={enabled}
                disabled={busy || loading}
                onCheckedChange={onToggleEnabled}
              />
            </div>
          </div>
        </div>
        {error && (
          <div className="border-t border-border px-5 py-3">
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-base text-destructive">
              {error}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
        <header className="border-b border-border px-5 py-3">
          <h2 className="text-base font-medium">Allowed sites</h2>
          <p className="mt-0.5 text-base text-muted-foreground">Sites Roder may open in your browser without asking.</p>
        </header>
        {allowedDomains.length === 0 ? (
          <div className="px-5 py-8 text-center text-base text-muted-foreground">None yet</div>
        ) : (
          <ul className="divide-y divide-border px-5">
            {allowedDomains.map((domain) => (
              <li key={domain} className="flex items-center py-3 text-base text-foreground">
                {domain}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function ChromeDetailScreen({
  connected,
  busy,
  syncingPolicy = false,
  error,
  syncError = null,
  onBack,
  onReinstall,
  onRemove,
  onPermissionChange,
  onAddDomain,
  onRemoveDomain,
  onRetrySync,
}: {
  connected: boolean;
  busy: boolean;
  syncingPolicy?: boolean;
  error: string | null;
  syncError?: string | null;
  onBack: () => void;
  onReinstall: () => void;
  onRemove: () => void;
  onPermissionChange: (key: ComputerUsePermissionKey, value: ComputerUsePermission) => void;
  onAddDomain: (list: ComputerUseDomainList, domain: string) => void;
  onRemoveDomain: (list: ComputerUseDomainList, domain: string) => void;
  onRetrySync?: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-6">
      <button
        type="button"
        className="flex items-center gap-1.5 text-base text-muted-foreground transition-colors hover:text-foreground"
        onClick={onBack}
      >
        <ChevronLeft className="size-4" />
        <span>Back</span>
        <span className="text-muted-foreground/60">·</span>
        <span>Computer use</span>
        <span className="text-muted-foreground/60">·</span>
        <span className="text-foreground">Google Chrome</span>
      </button>

      <header className="flex items-start justify-between gap-6">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Globe className="size-6" />
          </div>
          <div>
            <h1 className="text-lg font-medium">Google Chrome</h1>
            <div className="mt-1 flex items-center gap-1.5 text-base">
              <span
                className={cn(
                  "inline-block size-2 rounded-full",
                  connected ? "bg-emerald-500" : "bg-muted-foreground/50",
                )}
              />
              <span className="text-muted-foreground">
                {connected ? (syncingPolicy ? "Connected · syncing rules…" : "Connected") : "Not connected"}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={onReinstall}>
            <RefreshCw className="size-3.5" />
            Reinstall extension
          </Button>
          <Button variant="warning" size="sm" disabled={busy} onClick={onRemove}>
            Remove extension
          </Button>
        </div>
      </header>

      {!connected && (
        <div
          role="status"
          className="rounded-xl bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground ring-1 ring-border/70"
        >
          Saved locally · syncs when Chrome connects
        </div>
      )}

      {connected && syncError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-base text-destructive"
        >
          <span className="min-w-0 flex-1">{syncError}</span>
          {onRetrySync && (
            <Button variant="outline" size="sm" disabled={syncingPolicy} onClick={onRetrySync}>
              <RefreshCw className={cn("size-3.5", syncingPolicy && "animate-spin")} />
              Retry
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-base text-destructive">
          {error}
        </div>
      )}

      <PermissionsCard onPermissionChange={onPermissionChange} />

      <DomainListCard
        title="Blocked domains"
        description="Roder will never open these sites in your browser."
        emptyState="No blocked domains"
        list="blockedDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
      <DomainListCard
        title="Allowed domains"
        description="Domains that open without asking."
        emptyState="No allowed domains"
        list="allowedDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
      <DomainListCard
        title="Blocked download domains"
        description="Roder will never download files from these sites."
        emptyState="No blocked download domains"
        list="blockedDownloadDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
      <DomainListCard
        title="Allowed download domains"
        description="Downloads from these domains are allowed without asking."
        emptyState="No allowed download domains"
        list="allowedDownloadDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
      <DomainListCard
        title="Blocked upload domains"
        description="Roder will never upload files to these sites."
        emptyState="No blocked upload domains"
        list="blockedUploadDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
      <DomainListCard
        title="Allowed upload domains"
        description="Uploads to these domains are allowed without asking."
        emptyState="No allowed upload domains"
        list="allowedUploadDomains"
        onAddDomain={onAddDomain}
        onRemoveDomain={onRemoveDomain}
      />
    </div>
  );
}

const permissionRows: Array<{ key: ComputerUsePermissionKey; label: string; description: string }> = [
  { key: "approval", label: "Approval", description: "Ask for approval before opening websites." },
  { key: "history", label: "History", description: "Ask before accessing your browser history." },
  { key: "downloads", label: "Downloads", description: "Ask before downloading files from websites." },
  { key: "uploads", label: "Uploads", description: "Ask before uploading files to websites." },
];

const permissionItems: Record<ComputerUsePermission, string> = {
  allow: "Always allow",
  ask: "Ask",
  never: "Never",
};

function PermissionsCard({
  onPermissionChange,
}: {
  onPermissionChange: (key: ComputerUsePermissionKey, value: ComputerUsePermission) => void;
}): React.JSX.Element {
  const permissions = useComputerUseStore((state) => state.permissions);

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="border-b border-border px-5 py-3">
        <h2 className="text-base font-medium">Permissions</h2>
      </header>
      <div className="divide-y divide-border px-5">
        {permissionRows.map((row) => (
          <div key={row.key} className="flex min-h-14 items-center gap-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-base text-foreground">{row.label}</div>
              <div className="mt-0.5 text-base text-muted-foreground">{row.description}</div>
            </div>
            <Select
              items={permissionItems}
              value={permissions[row.key]}
              onValueChange={(value) => onPermissionChange(row.key, (value ?? "ask") as ComputerUsePermission)}
            >
              <SelectTrigger className="w-[160px] border border-border bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {(Object.keys(permissionItems) as ComputerUsePermission[]).map((option) => (
                    <SelectItem key={option} value={option}>
                      {permissionItems[option]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
    </section>
  );
}

function DomainListCard({
  title,
  description,
  emptyState,
  list,
  onAddDomain,
  onRemoveDomain,
}: {
  title: string;
  description: string;
  emptyState: string;
  list: ComputerUseDomainList;
  onAddDomain: (list: ComputerUseDomainList, domain: string) => void;
  onRemoveDomain: (list: ComputerUseDomainList, domain: string) => void;
}): React.JSX.Element {
  const domains = useComputerUseStore((state) => state[list]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const inputId = `add-domain-${list}`;

  useEffect(() => {
    if (adding) {
      inputRef.current?.focus();
    }
  }, [adding]);

  function commit(): void {
    const value = draft.trim();
    if (value) {
      onAddDomain(list, value);
    }
    setDraft("");
    setAdding(false);
  }

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-base font-medium">{title}</h2>
          <p className="mt-0.5 text-base text-muted-foreground">{description}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0"
          onClick={() => {
            setAdding(true);
            setDraft("");
          }}
        >
          <Plus className="size-3.5" />
          Add
        </Button>
      </header>

      {adding && (
        <div className="flex items-center gap-2 border-b border-border px-5 py-3">
          <input
            ref={inputRef}
            id={inputId}
            value={draft}
            aria-label={`Add ${title.toLowerCase()}`}
            placeholder="example.com"
            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commit();
              } else if (event.key === "Escape") {
                setDraft("");
                setAdding(false);
              }
            }}
          />
          <Button variant="accent" size="sm" disabled={!draft.trim()} onClick={commit}>
            Add
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft("");
              setAdding(false);
            }}
          >
            Cancel
          </Button>
        </div>
      )}

      {domains.length === 0 ? (
        <div className="px-5 py-8 text-center text-base text-muted-foreground">{emptyState}</div>
      ) : (
        <ul className="divide-y divide-border px-5">
          {domains.map((domain) => (
            <li key={domain} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 truncate font-mono text-sm text-foreground">{domain}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${domain}`}
                onClick={() => onRemoveDomain(list, domain)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
