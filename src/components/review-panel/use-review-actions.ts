import { useEffect, useState } from "react";
import {
  activeReviewFromStartResult,
  type ActiveAiReview,
  type ReviewCapabilities,
} from "@/components/review-panel/review-types";
import { formatIpcError } from "@/lib/ipc-error";
import {
  roderIpc,
  type ReviewPublisherDescriptor,
  type VcsLineOfWork,
  type VcsStatus,
  type VcsSyncOperation,
} from "@/lib/roder-ipc";

export function useReviewActions({
  threadId,
  workspaceId,
  rootId,
  capabilities,
  onNotice,
  onError,
  onRefreshReview,
}: {
  threadId: string;
  workspaceId: string;
  rootId: string;
  capabilities: ReviewCapabilities;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
  onRefreshReview: () => void;
}) {
  const workspaceKey = workspaceId && rootId ? `${workspaceId}:${rootId}` : "";
  const [vcsStatusEntry, setVcsStatusEntry] = useState<{ key: string; status: VcsStatus | null } | null>(null);
  const [vcsLinesEntry, setVcsLinesEntry] = useState<{ key: string; lines: VcsLineOfWork[] } | null>(null);
  const [vcsLoading, setVcsLoading] = useState(false);
  const [vcsBusy, setVcsBusy] = useState(false);

  const [publishers, setPublishers] = useState<ReviewPublisherDescriptor[]>([]);
  const [activeReviewEntry, setActiveReviewEntry] = useState<{ threadId: string; review: ActiveAiReview } | null>(null);
  const [aiReviewRunning, setAiReviewRunning] = useState(false);
  const [publishingReview, setPublishingReview] = useState(false);
  const [publishDialogThreadId, setPublishDialogThreadId] = useState<string | null>(null);
  const [selectedPublisherId, setSelectedPublisherId] = useState("");
  const [publishTarget, setPublishTarget] = useState("");
  const [publishDryRun, setPublishDryRun] = useState(false);

  const vcsStatus =
    capabilities.canVcsStatus && workspaceKey && vcsStatusEntry?.key === workspaceKey ? vcsStatusEntry.status : null;
  const vcsLines =
    capabilities.canVcsLines && workspaceKey && vcsLinesEntry?.key === workspaceKey ? vcsLinesEntry.lines : [];
  const effectivePublishers = capabilities.canListPublishers ? publishers : [];
  const activeReview = activeReviewEntry?.threadId === threadId ? activeReviewEntry.review : null;
  const publishDialogOpen = publishDialogThreadId === threadId && activeReview !== null;

  function setPublishDialogOpen(open: boolean): void {
    setPublishDialogThreadId(open ? threadId : null);
  }

  async function refreshVcsStatus(): Promise<void> {
    if (!capabilities.canVcsStatus || !workspaceId || !rootId) {
      return;
    }
    const key = `${workspaceId}:${rootId}`;
    try {
      const next = await roderIpc.vcsStatus({ workspaceId, id: rootId });
      setVcsStatusEntry({ key, status: next });
    } catch {
      setVcsStatusEntry({ key, status: null });
    }
  }

  async function refreshVcsLines(): Promise<void> {
    if (!capabilities.canVcsLines || !workspaceId || !rootId) {
      return;
    }
    const key = `${workspaceId}:${rootId}`;
    setVcsLoading(true);
    try {
      const next = await roderIpc.listVcsLines({ workspaceId, id: rootId });
      setVcsLinesEntry({ key, lines: Array.isArray(next) ? next : [] });
    } catch {
      setVcsLinesEntry({ key, lines: [] });
    } finally {
      setVcsLoading(false);
    }
  }

  async function refreshPublishers(): Promise<void> {
    if (!capabilities.canListPublishers) {
      return;
    }
    try {
      const result = await roderIpc.listReviewPublishers();
      const next = result.publishers ?? [];
      setPublishers(next);
      setSelectedPublisherId((current) =>
        current && next.some((item) => item.id === current) ? current : (next[0]?.id ?? ""),
      );
    } catch {
      setPublishers([]);
    }
  }

  useEffect(() => {
    if (!workspaceId || !rootId) {
      return;
    }
    let cancelled = false;
    const key = `${workspaceId}:${rootId}`;
    if (capabilities.canVcsStatus) {
      void (async () => {
        try {
          const status = await roderIpc.vcsStatus({ workspaceId, id: rootId });
          if (!cancelled) setVcsStatusEntry({ key, status });
        } catch {
          if (!cancelled) setVcsStatusEntry({ key, status: null });
        }
      })();
    }
    if (capabilities.canVcsLines) {
      void (async () => {
        try {
          const lines = await roderIpc.listVcsLines({ workspaceId, id: rootId });
          if (!cancelled) setVcsLinesEntry({ key, lines: Array.isArray(lines) ? lines : [] });
        } catch {
          if (!cancelled) setVcsLinesEntry({ key, lines: [] });
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [workspaceId, rootId, capabilities.canVcsStatus, capabilities.canVcsLines]);

  useEffect(() => {
    if (!capabilities.canListPublishers) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const result = await roderIpc.listReviewPublishers();
        if (cancelled) return;
        const available = result.publishers ?? [];
        setPublishers(available);
        setSelectedPublisherId((current) =>
          current && available.some((item) => item.id === current) ? current : (available[0]?.id ?? ""),
        );
      } catch {
        if (!cancelled) setPublishers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [capabilities.canListPublishers]);

  async function switchVcsLine(line: VcsLineOfWork): Promise<void> {
    if (!capabilities.canVcsLineSwitch || !workspaceId || !rootId || vcsBusy) {
      return;
    }
    setVcsBusy(true);
    onError(null);
    onNotice(null);
    try {
      const result = await roderIpc.switchVcsLine({ workspaceId, id: rootId }, line.id);
      onNotice(result.message || `Switched to ${line.name}.`);
      await Promise.all([refreshVcsStatus(), refreshVcsLines()]);
      onRefreshReview();
    } catch (err) {
      onError(formatIpcError(err));
    } finally {
      setVcsBusy(false);
    }
  }

  async function syncVcs(operation: VcsSyncOperation): Promise<void> {
    if (!capabilities.canVcsSync || !workspaceId || !rootId || vcsBusy) {
      return;
    }
    setVcsBusy(true);
    onError(null);
    onNotice(null);
    try {
      const result = await roderIpc.syncVcs({ workspaceId, id: rootId }, operation);
      const fallbackVerb = operation === "fetch" ? "Fetched" : operation === "pull" ? "Pulled" : "Pushed";
      onNotice(result.message || `${fallbackVerb} repository updates.`);
      await Promise.all([refreshVcsStatus(), refreshVcsLines()]);
      onRefreshReview();
    } catch (err) {
      onError(formatIpcError(err));
    } finally {
      setVcsBusy(false);
    }
  }

  async function startAiReview(): Promise<void> {
    if (!capabilities.canStartReview || !threadId || aiReviewRunning) {
      return;
    }
    setAiReviewRunning(true);
    onError(null);
    onNotice(null);
    try {
      const result = await roderIpc.startReview({
        threadId,
        target: { kind: "uncommittedChanges" },
        delivery: "inline",
      });
      const review = activeReviewFromStartResult(result);
      setActiveReviewEntry({ threadId, review });
      const count = review.output?.findings.length ?? 0;
      onNotice(
        count === 0
          ? "AI review completed with no findings."
          : `AI review completed with ${count} ${count === 1 ? "finding" : "findings"}.`,
      );
      if (capabilities.canListPublishers) {
        void refreshPublishers();
      }
    } catch (err) {
      onError(formatIpcError(err));
    } finally {
      setAiReviewRunning(false);
    }
  }

  async function confirmPublishReview(): Promise<void> {
    if (!activeReview || !capabilities.canPublishReview || publishingReview) {
      return;
    }
    const publisherId = selectedPublisherId || effectivePublishers[0]?.id;
    if (!publisherId) {
      return;
    }
    setPublishingReview(true);
    onError(null);
    onNotice(null);
    try {
      const trimmedTarget = publishTarget.trim();
      const result = await roderIpc.publishReview({
        reviewId: activeReview.reviewId,
        publisherId,
        ...(trimmedTarget ? { destination: { publisherId, target: trimmedTarget } } : {}),
        dryRun: publishDryRun,
      });
      setActiveReviewEntry((current) =>
        current && current.threadId === threadId
          ? { threadId, review: { ...current.review, published: result } }
          : current,
      );
      setPublishDialogOpen(false);
      onNotice(
        publishDryRun
          ? `Dry run preview prepared for ${result.publishedFindings} ${result.publishedFindings === 1 ? "finding" : "findings"}.`
          : `Published ${result.publishedFindings} ${result.publishedFindings === 1 ? "finding" : "findings"} via ${result.publisherId}.`,
      );
    } catch (err) {
      onError(formatIpcError(err));
    } finally {
      setPublishingReview(false);
    }
  }

  return {
    vcsStatus,
    vcsLines,
    vcsLoading,
    vcsBusy,
    publishers: effectivePublishers,
    activeReview,
    aiReviewRunning,
    publishingReview,
    publishDialogOpen,
    selectedPublisherId,
    publishTarget,
    publishDryRun,
    setPublishDialogOpen,
    setSelectedPublisherId,
    setPublishTarget,
    setPublishDryRun,
    refreshVcsLines,
    switchVcsLine,
    syncVcs,
    startAiReview,
    confirmPublishReview,
    dismissActiveReview: () => setActiveReviewEntry(null),
  };
}
