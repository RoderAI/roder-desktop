import { Link } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, ExternalLink, FileCheck2, MessageSquare, UserMinus } from "lucide-react";
import { MessageContent } from "@/components/message-content";
import {
  findRelatedBoardEntries,
  formatChannel,
  formatHandle,
  formatIssueKey,
  issueSourceLabel,
} from "@/components/swarm/swarm-board-helpers";
import { formatSwarmTime, ownerAccent } from "@/components/swarm/swarm-ui-format";
import {
  SwarmIssueStatusIcon,
  SwarmMetaChip,
  SwarmOwnerBadge,
  SwarmStatusPill,
} from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SwarmBoardEntry, SwarmIssue, SwarmOwner, SwarmOwnerRole } from "@/types/swarm";

export type SwarmIssueDetailProps = {
  issue: SwarmIssue;
  owner: SwarmOwner | null;
  board: SwarmBoardEntry[];
  onBack: () => void;
  onInspectOwner: (ownerId: string) => void;
};

const WORKER_ROLE: SwarmOwnerRole = "worker";

export function SwarmIssueDetail({
  issue,
  owner,
  board,
  onBack,
  onInspectOwner,
}: SwarmIssueDetailProps): React.JSX.Element {
  const updatedTime = formatSwarmTime(issue.updatedAt);
  const relatedBoardEntries = findRelatedBoardEntries(issue, owner, board);
  const description = issue.description?.trim() ?? "";
  const evidence = issue.evidence?.trim() ?? "";

  return (
    <article aria-label={`Issue ${formatIssueKey(issue.key)}`} className="space-y-4">
      <div>
        <Button type="button" variant="ghost" size="sm" className="rounded-lg" onClick={onBack}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          All issues
        </Button>
      </div>

      <header className="space-y-2">
        <div className="flex items-start gap-2">
          <SwarmIssueStatusIcon status={issue.status} className="mt-1" />
          <h3 className="min-w-0 flex-1 text-base font-semibold text-foreground">
            <span className="mr-2 font-mono text-muted-foreground">{formatIssueKey(issue.key)}</span>
            {issue.title}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <SwarmStatusPill status={issue.status} />
          <SwarmMetaChip>{issueSourceLabel(issue.source)}</SwarmMetaChip>
          {issue.channel ? <SwarmMetaChip mono>{formatChannel(issue.channel)}</SwarmMetaChip> : null}
          {updatedTime ? <span className="ml-auto font-mono text-sm text-muted-foreground">{updatedTime}</span> : null}
        </div>
      </header>

      <IssueDetailOwnerSection issue={issue} owner={owner} onInspectOwner={onInspectOwner} />

      {issue.childThreadId ? (
        <div>
          <Link
            to="/threads/$threadId"
            params={{ threadId: issue.childThreadId }}
            search={true}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-card px-3 text-sm font-medium text-foreground ring-1 ring-border/70 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ExternalLink aria-hidden="true" className="size-3.5 text-muted-foreground" />
            Open worker thread
          </Link>
        </div>
      ) : null}

      {description ? (
        <section aria-label="Description" className="space-y-1.5">
          <h4 className="text-sm text-muted-foreground">Description</h4>
          <div className="rounded-xl bg-card p-3 text-base font-normal text-foreground ring-1 ring-border/70 [&_.message-markdown]:text-base [&_.message-markdown]:font-normal [&_.message-markdown]:leading-relaxed">
            <MessageContent text={description} />
          </div>
        </section>
      ) : null}

      {evidence ? (
        <section aria-label="Completion evidence" className="space-y-1.5">
          <h4 className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <FileCheck2 aria-hidden="true" className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            Evidence
          </h4>
          <div className="rounded-xl bg-muted/30 p-3 text-base font-normal text-foreground ring-1 ring-border/60 [&_.message-markdown]:text-base [&_.message-markdown]:font-normal [&_.message-markdown]:leading-relaxed">
            <MessageContent text={evidence} />
          </div>
        </section>
      ) : null}

      <IssueDetailRelatedBoard entries={relatedBoardEntries} />
    </article>
  );
}

function IssueDetailOwnerSection({
  issue,
  owner,
  onInspectOwner,
}: {
  issue: SwarmIssue;
  owner: SwarmOwner | null;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  if (owner) {
    return (
      <section aria-label="Issue owner" className="space-y-1.5">
        <h4 className="text-sm text-muted-foreground">Owner</h4>
        <button
          type="button"
          onClick={() => onInspectOwner(owner.id)}
          className="flex w-full items-center gap-2.5 rounded-xl bg-card p-3 text-left ring-1 ring-border/70 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SwarmOwnerBadge handle={owner.handle} name={owner.name} role={owner.role} status={owner.status} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-base font-medium text-foreground">{owner.name}</span>
              <span className="font-mono text-sm text-muted-foreground">{formatHandle(owner.handle)}</span>
            </div>
            {owner.roleLabel ? (
              <p className="truncate text-sm font-normal text-muted-foreground">{owner.roleLabel}</p>
            ) : null}
          </div>
          <SwarmStatusPill status={owner.status} />
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </section>
    );
  }

  const fallbackHandle = issue.ownerHandle?.trim() ?? "";
  const fallbackName = issue.ownerName?.trim() || fallbackHandle;

  if (fallbackHandle || fallbackName) {
    return (
      <section aria-label="Issue owner" className="space-y-1.5">
        <h4 className="text-sm text-muted-foreground">Owner</h4>
        <div className="flex items-center gap-2.5 rounded-xl bg-card p-3 ring-1 ring-border/70">
          <SwarmOwnerBadge handle={fallbackHandle || fallbackName} name={fallbackName} role={WORKER_ROLE} size="md" />
          <div className="min-w-0 flex-1">
            <span className="truncate text-base font-medium text-foreground">{fallbackName}</span>
            {fallbackHandle ? (
              <span className="ml-1.5 font-mono text-sm text-muted-foreground">{formatHandle(fallbackHandle)}</span>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Issue owner" className="space-y-1.5">
      <h4 className="text-sm text-muted-foreground">Owner</h4>
      <div className="flex items-center gap-2.5 rounded-xl bg-muted/30 p-3 ring-1 ring-border/60">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
          <UserMinus aria-hidden="true" className="size-4" />
        </span>
        <div>
          <p className="text-base font-medium text-foreground">Unassigned</p>
          <p className="text-sm font-normal text-muted-foreground">No swarm owner has claimed this issue yet.</p>
        </div>
      </div>
    </section>
  );
}

function IssueDetailRelatedBoard({ entries }: { entries: SwarmBoardEntry[] }): React.JSX.Element | null {
  if (entries.length === 0) return null;

  return (
    <section aria-label="Related board entries" className="space-y-1.5">
      <h4 className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <MessageSquare aria-hidden="true" className="size-3.5" />
        Related board activity ({entries.length})
      </h4>
      <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card ring-1 ring-border/65">
        {entries.map((entry) => {
          const time = formatSwarmTime(entry.timestamp);
          const fromAccent = ownerAccent(
            entry.fromHandle,
            normalizeHandleSimple(entry.fromHandle) === "coordinator" ? "coordinator" : "worker",
          );
          return (
            <li key={entry.id} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className={cn("font-mono font-medium", fromAccent.textClass)}>
                  {formatHandle(entry.fromHandle)}
                </span>
                {entry.toHandles.length > 0 ? (
                  <>
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {entry.toHandles.map((handle) => formatHandle(handle)).join(", ")}
                    </span>
                  </>
                ) : null}
                {entry.channel ? <SwarmMetaChip mono>{formatChannel(entry.channel)}</SwarmMetaChip> : null}
                <span className="ml-auto font-mono text-xs text-muted-foreground">
                  #{entry.seq}
                  {time ? ` · ${time}` : ""}
                </span>
              </div>
              {entry.text.trim() ? (
                <p className="mt-1 line-clamp-2 text-sm font-normal text-muted-foreground">{entry.text.trim()}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function normalizeHandleSimple(handle: string): string {
  return handle.trim().replace(/^@+/u, "").toLowerCase();
}
