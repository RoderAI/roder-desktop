import { useId, useState } from "react";
import {
  ArrowDownUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  MessageSquare,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { MessageContent } from "@/components/message-content";
import {
  boardKindChipClass,
  boardKindLabel,
  buildBoardIndexes,
  collectBoardHandles,
  deduplicateHandles,
  filterAndSortBoardEntries,
  filterPillClass,
  formatChannel,
  formatHandle,
  isLongBoardText,
  KIND_FILTERS,
  normalizeHandle,
  previewBoardText,
  UNASSIGNED_FILTER,
  workStatusToIssueStatus,
  type BoardKindFilter,
  type BoardOrder,
} from "@/components/swarm/swarm-board-helpers";
import { formatOwnerDisplayLabel, formatSwarmTime, ownerAccent } from "@/components/swarm/swarm-ui-format";
import { SwarmEmptyState, SwarmMetaChip, SwarmOwnerBadge, SwarmStatusDot } from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import type { SwarmBoardEntry, SwarmOwner, SwarmSnapshot } from "@/types/swarm";

export type SwarmBoardTabProps = {
  snapshot: SwarmSnapshot;
  ownerFilter: string | null;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  onInspectOwner: (ownerId: string) => void;
};

export function SwarmBoardTab({
  snapshot,
  ownerFilter,
  onOwnerFilterChange,
  onInspectOwner,
}: SwarmBoardTabProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<BoardKindFilter>("all");
  const [showLifecycle, setShowLifecycle] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [order, setOrder] = useState<BoardOrder>("newest");
  const [expandedEntryIds, setExpandedEntryIds] = useState<string[]>([]);

  if (snapshot.board.length === 0) {
    return (
      <SwarmEmptyState
        icon={<MessageSquare aria-hidden="true" className="size-5 text-muted-foreground" />}
        title="No board activity yet"
        description="Dispatches, messages, handoffs, and claimable work posts will appear here as agents coordinate."
      />
    );
  }

  const { ownerById, ownerByHandle, entrySeqByPostId, normalizedChannels, lifecycleCount } =
    buildBoardIndexes(snapshot);
  const boardHandles = collectBoardHandles(snapshot, ownerFilter);
  const activeChannel =
    selectedChannel && normalizedChannels.some((ch) => ch.toLowerCase() === selectedChannel.toLowerCase())
      ? selectedChannel
      : null;

  const { orderedEntries, hiddenLifecycleMatches } = filterAndSortBoardEntries(snapshot.board, {
    ownerFilter,
    activeChannel,
    kindFilter,
    query,
    showLifecycle,
    order,
  });
  const hasActiveFilters = Boolean(query.trim() || ownerFilter || activeChannel || kindFilter !== "all");
  const drawerActiveCount = (activeChannel ? 1 : 0) + (kindFilter !== "all" ? 1 : 0) + (showLifecycle ? 1 : 0);
  const showFilterDrawer = filtersOpen || drawerActiveCount > 0;
  const expandedEntrySet = new Set(expandedEntryIds);

  function clearFilters(): void {
    setQuery("");
    setSelectedChannel(null);
    setKindFilter("all");
    onOwnerFilterChange(null);
  }

  function toggleExpanded(entryId: string): void {
    setExpandedEntryIds((current) =>
      current.includes(entryId) ? current.filter((id) => id !== entryId) : [...current, entryId],
    );
  }

  return (
    <div className="space-y-3">
      <BoardFilterBar
        query={query}
        onQueryChange={setQuery}
        order={order}
        onToggleOrder={() => setOrder((current) => (current === "newest" ? "oldest" : "newest"))}
        filtersOpen={showFilterDrawer}
        drawerActiveCount={drawerActiveCount}
        onToggleFilters={() => setFiltersOpen((current) => !current)}
        boardHandles={boardHandles}
        ownerByHandle={ownerByHandle}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={onOwnerFilterChange}
        channels={normalizedChannels}
        activeChannel={activeChannel}
        onSelectChannel={setSelectedChannel}
        kindFilter={kindFilter}
        onSelectKind={setKindFilter}
        lifecycleCount={lifecycleCount}
        showLifecycle={showLifecycle}
        onToggleLifecycle={() => setShowLifecycle((current) => !current)}
      />

      {orderedEntries.length === 0 ? (
        <BoardFilteredEmptyState
          hasActiveFilters={hasActiveFilters}
          hiddenLifecycleMatches={hiddenLifecycleMatches}
          onClearFilters={clearFilters}
          onShowLifecycle={() => setShowLifecycle(true)}
        />
      ) : (
        <ol aria-label="Swarm board feed" className="space-y-2">
          {orderedEntries.map((entry) => (
            <BoardFeedCard
              key={entry.id}
              entry={entry}
              ownerById={ownerById}
              ownerByHandle={ownerByHandle}
              entrySeqByPostId={entrySeqByPostId}
              expanded={expandedEntrySet.has(entry.id)}
              onToggleExpand={() => toggleExpanded(entry.id)}
              onOwnerFilterChange={onOwnerFilterChange}
              onInspectOwner={onInspectOwner}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function BoardFilteredEmptyState({
  hasActiveFilters,
  hiddenLifecycleMatches,
  onClearFilters,
  onShowLifecycle,
}: {
  hasActiveFilters: boolean;
  hiddenLifecycleMatches: number;
  onClearFilters: () => void;
  onShowLifecycle: () => void;
}): React.JSX.Element {
  const description =
    hiddenLifecycleMatches > 0 && !hasActiveFilters
      ? `${hiddenLifecycleMatches} quiet lifecycle ${hiddenLifecycleMatches === 1 ? "entry is" : "entries are"} folded.`
      : "Adjust or clear active filters to inspect the rest of the swarm feed.";

  const action =
    hasActiveFilters || hiddenLifecycleMatches > 0 ? (
      <div className="flex flex-wrap items-center justify-center gap-2">
        {hasActiveFilters ? (
          <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : null}
        {hiddenLifecycleMatches > 0 ? (
          <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={onShowLifecycle}>
            Show {hiddenLifecycleMatches} lifecycle {hiddenLifecycleMatches === 1 ? "entry" : "entries"}
          </Button>
        ) : null}
      </div>
    ) : undefined;

  return (
    <SwarmEmptyState
      icon={<MessageSquare aria-hidden="true" className="size-5 text-muted-foreground" />}
      title="No matching board entries"
      description={description}
      action={action}
    />
  );
}

function BoardFilterBar({
  query,
  onQueryChange,
  order,
  onToggleOrder,
  filtersOpen,
  drawerActiveCount,
  onToggleFilters,
  boardHandles,
  ownerByHandle,
  ownerFilter,
  onOwnerFilterChange,
  channels,
  activeChannel,
  onSelectChannel,
  kindFilter,
  onSelectKind,
  lifecycleCount,
  showLifecycle,
  onToggleLifecycle,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  order: BoardOrder;
  onToggleOrder: () => void;
  filtersOpen: boolean;
  drawerActiveCount: number;
  onToggleFilters: () => void;
  boardHandles: string[];
  ownerByHandle: Map<string, SwarmOwner>;
  ownerFilter: string | null;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  channels: string[];
  activeChannel: string | null;
  onSelectChannel: (channel: string | null) => void;
  kindFilter: BoardKindFilter;
  onSelectKind: (kind: BoardKindFilter) => void;
  lifecycleCount: number;
  showLifecycle: boolean;
  onToggleLifecycle: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <InputGroup className="h-8 min-w-0 flex-1 bg-card shadow-none ring-border/70">
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search board entries"
            placeholder="Search posts, @handles, #channels…"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
          {query ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton aria-label="Clear board search" onClick={() => onQueryChange("")}>
                <X aria-hidden="true" className="size-3.5" />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>

        <button
          type="button"
          aria-expanded={filtersOpen}
          onClick={onToggleFilters}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium ring-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            filtersOpen || drawerActiveCount > 0
              ? "bg-accent/65 text-foreground ring-border/80"
              : "bg-card text-muted-foreground ring-border/70 hover:bg-accent/50 hover:text-foreground",
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="size-3.5" />
          <span>Filters</span>
          {drawerActiveCount > 0 ? (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground/10 px-1 font-mono text-xs text-foreground">
              {drawerActiveCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-label={`Sort order: ${order === "newest" ? "Newest first" : "Oldest first"}`}
          onClick={onToggleOrder}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-card px-2.5 text-sm font-medium text-muted-foreground ring-1 ring-border/70 transition-colors outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDownUp aria-hidden="true" className="size-3.5" />
          {order === "newest" ? "Newest" : "Oldest"}
        </button>
      </div>

      <BoardOwnerFilterRow
        boardHandles={boardHandles}
        ownerByHandle={ownerByHandle}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={onOwnerFilterChange}
      />

      {filtersOpen ? (
        <div className="space-y-1.5 rounded-xl bg-muted/25 p-2 ring-1 ring-border/55">
          <BoardChannelFilterRow channels={channels} activeChannel={activeChannel} onSelectChannel={onSelectChannel} />
          <BoardKindFilterRow
            kindFilter={kindFilter}
            onSelectKind={onSelectKind}
            lifecycleCount={lifecycleCount}
            showLifecycle={showLifecycle}
            onToggleLifecycle={onToggleLifecycle}
          />
        </div>
      ) : null}
    </div>
  );
}

function BoardOwnerFilterRow({
  boardHandles,
  ownerByHandle,
  ownerFilter,
  onOwnerFilterChange,
}: {
  boardHandles: string[];
  ownerByHandle: Map<string, SwarmOwner>;
  ownerFilter: string | null;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element | null {
  const normalizedOwnerFilter = ownerFilter ? normalizeHandle(ownerFilter).toLowerCase() : null;
  if (boardHandles.length === 0 && normalizedOwnerFilter !== UNASSIGNED_FILTER) return null;

  return (
    <div role="group" aria-label="Filter board by owner" className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-pressed={ownerFilter === null}
        onClick={() => onOwnerFilterChange(null)}
        className={filterPillClass(ownerFilter === null)}
      >
        All
      </button>
      {normalizedOwnerFilter === UNASSIGNED_FILTER ? (
        <button
          type="button"
          aria-pressed={true}
          onClick={() => onOwnerFilterChange(null)}
          className={filterPillClass(true)}
        >
          Unassigned
        </button>
      ) : null}
      {boardHandles.map((handle) => {
        const active = normalizedOwnerFilter === handle.toLowerCase();
        const owner = ownerByHandle.get(handle.toLowerCase());
        const role = owner?.role ?? (handle.toLowerCase() === "coordinator" ? "coordinator" : "worker");
        const accent = ownerAccent(handle, role);
        const label = formatOwnerDisplayLabel(owner?.name, handle);
        return (
          <button
            key={handle}
            type="button"
            title={`${label} (${formatHandle(handle)})`}
            aria-pressed={active}
            onClick={() => onOwnerFilterChange(active ? null : handle)}
            className={filterPillClass(active)}
          >
            <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", accent.dotClass)} />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function BoardChannelFilterRow({
  channels,
  activeChannel,
  onSelectChannel,
}: {
  channels: string[];
  activeChannel: string | null;
  onSelectChannel: (channel: string | null) => void;
}): React.JSX.Element | null {
  if (channels.length === 0) return null;

  return (
    <div role="group" aria-label="Filter board by channel" className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-pressed={activeChannel === null}
        onClick={() => onSelectChannel(null)}
        className={filterPillClass(activeChannel === null)}
      >
        All channels
      </button>
      {channels.map((channel) => {
        const active = activeChannel?.toLowerCase() === channel.toLowerCase();
        return (
          <button
            key={channel}
            type="button"
            aria-pressed={active}
            onClick={() => onSelectChannel(active ? null : channel)}
            className={cn(filterPillClass(active), "font-mono")}
          >
            {formatChannel(channel)}
          </button>
        );
      })}
    </div>
  );
}

function BoardKindFilterRow({
  kindFilter,
  onSelectKind,
  lifecycleCount,
  showLifecycle,
  onToggleLifecycle,
}: {
  kindFilter: BoardKindFilter;
  onSelectKind: (kind: BoardKindFilter) => void;
  lifecycleCount: number;
  showLifecycle: boolean;
  onToggleLifecycle: () => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div role="group" aria-label="Filter board by kind" className="flex flex-wrap items-center gap-1">
        {KIND_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={kindFilter === item.id}
            onClick={() => onSelectKind(item.id)}
            className={filterPillClass(kindFilter === item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {lifecycleCount > 0 ? (
        <button
          type="button"
          aria-pressed={showLifecycle}
          onClick={onToggleLifecycle}
          className={cn(filterPillClass(showLifecycle), "ml-auto")}
        >
          {showLifecycle ? `Hide lifecycle (${lifecycleCount})` : `Lifecycle (${lifecycleCount})`}
        </button>
      ) : null}
    </div>
  );
}

function BoardFeedCard({
  entry,
  ownerById,
  ownerByHandle,
  entrySeqByPostId,
  expanded,
  onToggleExpand,
  onOwnerFilterChange,
  onInspectOwner,
}: {
  entry: SwarmBoardEntry;
  ownerById: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
  entrySeqByPostId: Map<string, number>;
  expanded: boolean;
  onToggleExpand: () => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  const bodyId = useId();
  const normalizedFrom = normalizeHandle(entry.fromHandle);
  const fromOwner =
    (entry.fromOwnerId ? ownerById.get(entry.fromOwnerId) : undefined) ??
    ownerByHandle.get(normalizedFrom.toLowerCase());
  const isLifecycle = entry.kind === "lifecycle";
  const replySeq = entry.replyToId ? entrySeqByPostId.get(entry.replyToId) : undefined;
  const trimmedText = entry.text.trim();
  const expandable = !isLifecycle && isLongBoardText(trimmedText);
  const renderedText = expandable && !expanded ? previewBoardText(trimmedText) : trimmedText;

  function activateHandle(handle: string, resolvedOwner?: SwarmOwner): void {
    const normalized = normalizeHandle(handle);
    if (!normalized || normalized.toLowerCase() === "all") {
      onOwnerFilterChange(null);
      return;
    }
    const owner = resolvedOwner ?? ownerByHandle.get(normalized.toLowerCase());
    if (owner) {
      onInspectOwner(owner.id);
      return;
    }
    onOwnerFilterChange(normalized);
  }

  return (
    <li
      className={cn(
        "rounded-xl px-3 py-2.5 ring-1",
        isLifecycle ? "bg-muted/25 ring-border/55" : "bg-card ring-border/65",
      )}
    >
      <BoardCardHeader
        entry={entry}
        normalizedFrom={normalizedFrom}
        fromOwner={fromOwner}
        ownerByHandle={ownerByHandle}
        onActivateHandle={activateHandle}
      />

      {entry.replyToId ? (
        <div className="mt-1.5 flex items-center gap-1 text-sm text-muted-foreground">
          <CornerDownRight aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="font-mono">Reply to #{replySeq !== undefined ? replySeq : entry.replyToId.slice(0, 8)}</span>
        </div>
      ) : null}

      {entry.workStatus ? (
        <BoardWorkBar
          workStatus={entry.workStatus}
          workOwnerHandle={entry.workOwnerHandle}
          workEvidence={entry.workEvidence}
          ownerByHandle={ownerByHandle}
          onActivateHandle={activateHandle}
        />
      ) : null}

      <BoardCardBody
        bodyId={bodyId}
        isLifecycle={isLifecycle}
        renderedText={renderedText}
        expandable={expandable}
        expanded={expanded}
        onToggleExpand={onToggleExpand}
      />
    </li>
  );
}

function BoardCardHeader({
  entry,
  normalizedFrom,
  fromOwner,
  ownerByHandle,
  onActivateHandle,
}: {
  entry: SwarmBoardEntry;
  normalizedFrom: string;
  fromOwner?: SwarmOwner;
  ownerByHandle: Map<string, SwarmOwner>;
  onActivateHandle: (handle: string, resolvedOwner?: SwarmOwner) => void;
}): React.JSX.Element {
  const fromRole = fromOwner?.role ?? (normalizedFrom.toLowerCase() === "coordinator" ? "coordinator" : "worker");
  const fromName = fromOwner?.name ?? normalizedFrom;
  const fromAccent = ownerAccent(fromOwner?.handle ?? normalizedFrom, fromRole);
  const formattedTime = formatSwarmTime(entry.timestamp);

  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <SwarmOwnerBadge
        handle={fromOwner?.handle ?? normalizedFrom}
        name={fromName}
        role={fromRole}
        status={fromOwner?.status}
        size="sm"
      />

      <div className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
        <button
          type="button"
          title={fromOwner ? `Inspect ${formatHandle(normalizedFrom)}` : `Filter by ${formatHandle(normalizedFrom)}`}
          onClick={() => onActivateHandle(normalizedFrom, fromOwner)}
          className={cn(
            "rounded-md px-1 py-0.5 font-mono text-sm font-medium transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
            fromAccent.textClass,
          )}
        >
          {formatHandle(normalizedFrom)}
        </button>

        <BoardRecipientList
          toHandles={entry.toHandles}
          ownerByHandle={ownerByHandle}
          onActivateHandle={onActivateHandle}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {entry.channel ? <SwarmMetaChip mono>{formatChannel(entry.channel)}</SwarmMetaChip> : null}
        <SwarmMetaChip className={boardKindChipClass(entry.kind)}>{boardKindLabel(entry.kind)}</SwarmMetaChip>
      </div>

      <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
        #{entry.seq}
        {formattedTime ? ` · ${formattedTime}` : ""}
      </span>
    </header>
  );
}

function BoardCardBody({
  bodyId,
  isLifecycle,
  renderedText,
  expandable,
  expanded,
  onToggleExpand,
}: {
  bodyId: string;
  isLifecycle: boolean;
  renderedText: string;
  expandable: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
}): React.JSX.Element | null {
  if (!renderedText) return null;

  return (
    <>
      <div
        id={bodyId}
        className={cn(
          "mt-2 min-w-0 break-words text-base font-normal text-foreground",
          "[&_.message-markdown]:text-base [&_.message-markdown]:font-normal [&_.message-markdown]:leading-relaxed",
          isLifecycle && "text-sm text-muted-foreground",
        )}
      >
        {isLifecycle ? <p className="whitespace-pre-wrap">{renderedText}</p> : <MessageContent text={renderedText} />}
      </div>

      {expandable ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggleExpand}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? (
            <>
              <ChevronUp aria-hidden="true" className="size-3.5" />
              Show less
            </>
          ) : (
            <>
              <ChevronDown aria-hidden="true" className="size-3.5" />
              Show more
            </>
          )}
        </button>
      ) : null}
    </>
  );
}

function BoardRecipientList({
  toHandles,
  ownerByHandle,
  onActivateHandle,
}: {
  toHandles: string[];
  ownerByHandle: Map<string, SwarmOwner>;
  onActivateHandle: (handle: string, resolvedOwner?: SwarmOwner) => void;
}): React.JSX.Element | null {
  const uniqueRecipients = deduplicateHandles(toHandles);
  if (uniqueRecipients.length === 0) return null;

  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        →
      </span>
      <span className="flex flex-wrap items-center gap-1">
        {uniqueRecipients.map(({ key, handle }) => {
          if (key === "all") {
            return (
              <span key={key} className="rounded-md bg-muted/40 px-1 py-0.5 font-mono text-sm text-muted-foreground">
                @all
              </span>
            );
          }
          const resolvedOwner = ownerByHandle.get(key);
          const recipientAccent = resolvedOwner ? ownerAccent(resolvedOwner.handle, resolvedOwner.role) : null;
          return (
            <button
              key={key}
              type="button"
              title={resolvedOwner ? `Inspect ${formatHandle(handle)}` : `Filter by ${formatHandle(handle)}`}
              onClick={() => onActivateHandle(handle, resolvedOwner)}
              className={cn(
                "rounded-md px-1 py-0.5 font-mono text-sm font-medium transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
                recipientAccent ? recipientAccent.textClass : "text-foreground",
              )}
            >
              {formatHandle(handle)}
            </button>
          );
        })}
      </span>
    </>
  );
}

const WORK_STATUS_LABELS: Record<"open" | "claimed" | "completed", string> = {
  open: "Open",
  claimed: "Claimed",
  completed: "Completed",
};

function BoardWorkBar({
  workStatus,
  workOwnerHandle,
  workEvidence,
  ownerByHandle,
  onActivateHandle,
}: {
  workStatus: "open" | "claimed" | "completed";
  workOwnerHandle?: string | null;
  workEvidence?: string | null;
  ownerByHandle: Map<string, SwarmOwner>;
  onActivateHandle: (handle: string, resolvedOwner?: SwarmOwner) => void;
}): React.JSX.Element {
  const ownerHandle = workOwnerHandle?.trim() ?? "";
  const evidence = workEvidence?.trim() ?? "";

  return (
    <div className="mt-2 rounded-lg bg-muted/30 px-2.5 py-1.5 ring-1 ring-border/55">
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        {workStatus === "completed" ? (
          <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <SwarmStatusDot status={workStatusToIssueStatus(workStatus)} />
        )}
        <span className="font-medium text-foreground">{WORK_STATUS_LABELS[workStatus]}</span>
        <BoardWorkBarTail
          workStatus={workStatus}
          ownerHandle={ownerHandle}
          ownerByHandle={ownerByHandle}
          onActivateHandle={onActivateHandle}
        />
      </div>
      {evidence ? (
        <p className="mt-1 line-clamp-2 font-mono text-sm font-normal text-muted-foreground">{evidence}</p>
      ) : null}
    </div>
  );
}

function BoardWorkBarTail({
  workStatus,
  ownerHandle,
  ownerByHandle,
  onActivateHandle,
}: {
  workStatus: "open" | "claimed" | "completed";
  ownerHandle: string;
  ownerByHandle: Map<string, SwarmOwner>;
  onActivateHandle: (handle: string, resolvedOwner?: SwarmOwner) => void;
}): React.JSX.Element | null {
  if (workStatus === "open") {
    return <span className="font-normal text-muted-foreground">· Claimable work item</span>;
  }
  if (!ownerHandle) {
    return null;
  }
  const resolved = ownerByHandle.get(normalizeHandle(ownerHandle).toLowerCase());
  const toneClass = resolved ? ownerAccent(resolved.handle, resolved.role).textClass : "text-foreground";
  const label = formatHandle(ownerHandle);

  return (
    <>
      <span className="font-normal text-muted-foreground">by</span>
      <button
        type="button"
        title={resolved ? `Inspect ${label}` : `Filter by ${label}`}
        onClick={() => onActivateHandle(ownerHandle, resolved)}
        className={cn(
          "rounded-md px-1 py-0.5 font-mono text-sm font-medium transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
          toneClass,
        )}
      >
        {label}
      </button>
    </>
  );
}
