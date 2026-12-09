import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type WheelEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMountEffect } from "@/hooks/use-mount-effect";
import type { TranscriptHistoryIndex } from "@/components/indexed-transcript";
import { sparseHistorySegments } from "@/lib/sparse-transcript-history";
import { messagesFromThread } from "@/lib/roder-thread";
import { TranscriptNavigation } from "@/components/transcript-navigation";
import {
  findTranscriptMatches,
  shouldInterceptTranscriptFind,
  stepTranscriptFindIndex,
  syncTranscriptFindHighlights,
  TranscriptFindBar,
  type TranscriptFindMatch,
} from "@/components/transcript-find-bar";
import {
  activeTranscriptNavigationId,
  buildTranscriptNavigation,
  transcriptNavigationTarget,
} from "@/lib/transcript-navigation";
import type { ConversationMessage, SkillDescriptor, SubagentLifecycleEvent } from "@/types/roder";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DotMatrixSpinner } from "@/components/ui/dot-matrix-spinner";
import { cn } from "@/lib/utils";
import {
  pruneTranscriptDisclosureState,
  setTranscriptDisclosureOpen,
  type TranscriptDisclosureState,
} from "@/lib/transcript-disclosure-state";
import {
  canScrollTranscriptViewportToBottom,
  nextTranscriptPinnedToEnd,
  shouldShowTranscriptScrollAffordance,
  transcriptFollowAction,
  transcriptScrollRestorationAction,
  transcriptScrollRestorationStateFromViewport,
  transcriptScrollAffordanceThresholdPx,
  transcriptVirtualPadding,
  type TranscriptScrollRestorationState,
} from "@/lib/transcript-scroll";
import {
  buildTranscriptRows,
  buildTranscriptHistoryRows,
  reconcileTranscriptRows,
  transcriptNestedDisclosureKey,
  transcriptRowDisclosureKeys,
  type TranscriptEntryRow,
  type TranscriptRow,
} from "@/lib/transcript-rows";
import { CompactToolGroup } from "./compact-tool-group";
import { MessageContent } from "./message-content";
import { OrchestratorSubagentsCard } from "./orchestrator-subagents-card";
import { PhaseMessage } from "./phase-message";
import { SubagentLifecycleChip } from "./subagent-lifecycle-chip";
import { SubagentMessageCard } from "./subagent-message-card";
import { subagentMessagesForMessage } from "@/lib/subagent-messages";
import { goalRuntimeMessageForMessage } from "@/lib/goal-runtime-messages";
import { GoalRuntimeNotice } from "@/components/goal-runtime-notice";
import { ToolActivityGroup } from "./tool-activity-group";
import { ToolTimelineItem } from "./tool-timeline-item";
import { ShimmerText } from "./tool-timeline-shared";
import { UserMessageContent } from "@/components/user-message-content";
import { useSkillsStore } from "@/stores/skills-store";
import {
  captureHistoryScrollAnchor,
  restoreHistoryScrollAnchor,
  shouldLoadOlderHistory,
  nestedScrollConsumesUpwardGesture,
  type HistoryScrollAnchor,
} from "@/lib/transcript-history";

export type TranscriptProps = {
  messages: ConversationMessage[];
  followSignal: number;
  bottomInsetPx?: number;
  activeTurnId?: string;
  scrollStateKey?: string;
  showWorkingIndicator?: boolean;
  workingStatus?: string;
  subagentLifecycleEvents?: readonly SubagentLifecycleEvent[];
  onCanScrollToBottomChange?: (canScrollToBottom: boolean) => void;
  historyCursor?: string | null;
  historyLoading?: boolean;
  hasOlderHistory?: boolean;
  loadingOlderHistory?: boolean;
  historyError?: string | null;
  onLoadOlderHistory?: () => Promise<void>;
  onRetryHistory?: () => Promise<void>;
  navigationThreadId?: string;
  onLoadNavigationMessage?: (id: string, isCancelled: () => boolean, signal: AbortSignal) => Promise<void>;
  onOpenSubagentsPanel?: () => void;
  indexedHistory?: TranscriptHistoryIndex;
};

const emptySubagentLifecycleEvents: SubagentLifecycleEvent[] = [];

const defaultTranscriptScrollStateKey = "default";
const transcriptScrollStateByKey = new Map<string, TranscriptScrollRestorationState>();

function indexedTranscriptLayout(history?: TranscriptHistoryIndex): { rows: TranscriptRow[]; overscan: number } {
  if (!history) return { rows: [], overscan: 8 };
  return {
    rows: buildTranscriptHistoryRows(history.index.olderCount, history.estimatedItemSize),
    overscan: 1,
  };
}

export function Transcript({
  activeTurnId,
  bottomInsetPx = 0,
  messages,
  followSignal,
  scrollStateKey = defaultTranscriptScrollStateKey,
  showWorkingIndicator = false,
  workingStatus,
  subagentLifecycleEvents = emptySubagentLifecycleEvents,
  onCanScrollToBottomChange,
  historyCursor = null,
  historyLoading = false,
  hasOlderHistory = false,
  loadingOlderHistory = false,
  historyError,
  onLoadOlderHistory,
  onRetryHistory,
  navigationThreadId,
  onLoadNavigationMessage,
  onOpenSubagentsPanel,
  indexedHistory,
}: TranscriptProps): React.JSX.Element {
  const skills = useSkillsStore((state) => state.skills);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastCanScrollToBottomRef = useRef<boolean | null>(null);
  const lastFollowSignalRef = useRef(followSignal);
  const lastTranscriptVersionRef = useRef("");
  const pendingScrollFrameRef = useRef<number | null>(null);
  const pinnedToEndRef = useRef(true);
  const previousScrollTopRef = useRef(0);
  const scrollObservationVersionRef = useRef(0);
  const restoredScrollStateKeyRef = useRef<string | null>(null);
  const scrollStateKeyRef = useRef(scrollStateKey);
  const transcriptRowsRef = useRef<TranscriptRow[]>([]);
  const transcriptRowKeysRef = useRef<Array<string | number>>([]);
  const userScrollIntentRef = useRef(false);
  const userScrollIntentTimeoutRef = useRef<number | null>(null);
  const indexedHistoryKey = indexedHistory
    ? `${indexedHistory.index.threadId}:${indexedHistory.index.before ?? ""}:${indexedHistory.index.olderCount}`
    : "";
  const previousIndexedHistoryKeyRef = useRef(indexedHistoryKey);
  const lastViewportAnchorRef = useRef<{ threadKey: string; anchor: HistoryScrollAnchor } | null>(null);
  const historyAnchorRef = useRef<(HistoryScrollAnchor & { threadKey: string; cursor: string | null }) | null>(null);
  const pendingNavigationRef = useRef<{ threadKey: string; id: string; controller: AbortController } | null>(null);
  const [disclosureOpenByKey, setDisclosureOpenByKey] = useState<TranscriptDisclosureState>({});
  const [pinnedToEnd, setPinnedToEnd] = useState(true);
  const [selectedNavigation, setSelectedNavigation] = useState<{ threadKey: string; id: string } | null>(null);
  const [navigationError, setNavigationError] = useState<{ threadKey: string; message: string } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const messageVersion = useMemo(() => {
    const lastMessage = messages.at(-1);
    return [
      messages.length,
      lastMessage?.id ?? "",
      lastMessage?.text.length ?? 0,
      lastMessage?.toolOutput?.length ?? 0,
      lastMessage?.toolSummary?.length ?? 0,
      lastMessage?.status ?? "",
      showWorkingIndicator ? "working" : "idle",
      bottomInsetPx,
    ].join(":");
  }, [bottomInsetPx, messages, showWorkingIndicator]);
  const previousTranscriptRowsRef = useRef<TranscriptRow[]>([]);
  const { rows: indexedRows, overscan } = useMemo(() => indexedTranscriptLayout(indexedHistory), [indexedHistory]);
  const transcriptRows = useMemo(() => {
    const rows = reconcileTranscriptRows(previousTranscriptRowsRef.current, [
      ...indexedRows,
      ...buildTranscriptRows({
        activeTurnId,
        messages,
        showWorkingIndicator,
        subagentLifecycleEvents,
      }),
    ]);
    previousTranscriptRowsRef.current = rows;
    return rows;
  }, [activeTurnId, messages, showWorkingIndicator, subagentLifecycleEvents, indexedRows]);
  const transcriptRowKeys = useMemo(() => transcriptRows.map((row) => row.key), [transcriptRows]);
  const rowKeyVersion = useMemo(() => transcriptRowKeys.join("\u0000"), [transcriptRowKeys]);
  const transcriptVersion = useMemo(() => [messageVersion, rowKeyVersion].join("\n"), [messageVersion, rowKeyVersion]);
  const transcriptHasActiveStreaming = useMemo(() => {
    if (showWorkingIndicator) {
      return true;
    }
    // Scan from the end: active streams live at the tail, so this exits in O(1)
    // on the per-delta hot path.
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.status === "streaming" || message.toolStatus === "running") {
        return true;
      }
    }
    return false;
  }, [messages, showWorkingIndicator]);
  scrollStateKeyRef.current = scrollStateKey;
  transcriptRowsRef.current = transcriptRows;
  transcriptRowKeysRef.current = transcriptRowKeys;

  const reportCanScrollToBottom = useCallback(
    (canScroll: boolean) => {
      if (lastCanScrollToBottomRef.current !== canScroll) {
        lastCanScrollToBottomRef.current = canScroll;
        onCanScrollToBottomChange?.(canScroll);
      }
    },
    [onCanScrollToBottomChange],
  );
  const disclosureKeys = useMemo(() => transcriptRows.flatMap(transcriptRowDisclosureKeys), [transcriptRows]);
  const setDisclosureOpen = useCallback((key: string, open: boolean) => {
    setDisclosureOpenByKey((state) => setTranscriptDisclosureOpen(state, key, open));
  }, []);
  const setPinnedToEndState = useCallback((nextPinnedToEnd: boolean) => {
    pinnedToEndRef.current = nextPinnedToEnd;
    setPinnedToEnd((currentPinnedToEnd) =>
      currentPinnedToEnd === nextPinnedToEnd ? currentPinnedToEnd : nextPinnedToEnd,
    );
  }, []);
  const rememberTranscriptScrollState = useCallback((key: string) => {
    // Initial measurement happens before restoration. Do not replace the saved
    // position with the temporary top-of-list viewport during that measurement.
    if (restoredScrollStateKeyRef.current !== key) return;
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    transcriptScrollStateByKey.set(key, transcriptScrollRestorationStateFromViewport(viewport, pinnedToEndRef.current));
    if (transcriptScrollStateByKey.size > 40) {
      const oldest = transcriptScrollStateByKey.keys().next().value;
      if (oldest) transcriptScrollStateByKey.delete(oldest);
    }
  }, []);

  useEffect(() => {
    setDisclosureOpenByKey((state) => pruneTranscriptDisclosureState(state, disclosureKeys));
  }, [disclosureKeys]);

  const getTranscriptRowKey = useCallback((index: number) => transcriptRowKeysRef.current[index] ?? index, []);
  const estimateTranscriptVirtualRowSize = useCallback(
    (index: number) => estimateTranscriptRowSize(transcriptRowsRef.current[index]),
    [],
  );
  const getTranscriptScrollElement = useCallback(() => viewportRef.current, []);
  const syncTranscriptScrollState = useCallback(
    (userScrollIntent: boolean, movingUp = false) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rowCount = transcriptRowsRef.current.length;
      const observedCanScrollToBottom = rowCount > 0 && canScrollTranscriptViewportToBottom(viewport);
      const nextPinnedToEnd = nextTranscriptPinnedToEnd({
        observedCanScrollToBottom,
        pinnedToEnd: pinnedToEndRef.current,
        userScrollIntent,
        movingUp,
      });
      setPinnedToEndState(nextPinnedToEnd);
      reportCanScrollToBottom(
        shouldShowTranscriptScrollAffordance({
          observedCanScrollToBottom,
          pinnedToEnd: nextPinnedToEnd,
          rowCount,
        }),
      );
    },
    [reportCanScrollToBottom, setPinnedToEndState],
  );
  const handleVirtualizerChange = useCallback(() => {
    // Measurements can look like a trip to the bottom without any user scroll.
    syncTranscriptScrollState(false);
    rememberTranscriptScrollState(scrollStateKeyRef.current);
  }, [rememberTranscriptScrollState, syncTranscriptScrollState]);
  const cancelPendingScrollFrame = useCallback(() => {
    if (pendingScrollFrameRef.current === null) {
      return;
    }
    cancelAnimationFrame(pendingScrollFrameRef.current);
    pendingScrollFrameRef.current = null;
  }, []);
  // TanStack Virtual returns mutable objects the React Compiler cannot memoize; this component is not compiled.
  // oxlint-disable-next-line react/incompatible-library
  const rowVirtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    // Resize anchoring must not pin a reader to the tail. The transcript handles append following and history prepends.
    anchorTo: pinnedToEnd ? "end" : "start",
    count: transcriptRows.length,
    estimateSize: estimateTranscriptVirtualRowSize,
    getItemKey: getTranscriptRowKey,
    getScrollElement: getTranscriptScrollElement,
    initialRect: { width: 768, height: 600 },
    onChange: handleVirtualizerChange,
    // A history slot is a bounded page, not one message. Avoid fetching eight pages
    // on either side of the viewport merely because the live tail uses that overscan.
    overscan,
    paddingEnd: bottomInsetPx,
    paddingStart: hasOlderHistory || historyLoading || historyError ? 40 : 0,
    scrollEndThreshold: transcriptScrollAffordanceThresholdPx,
  });

  // Shared by virtualizer/DOM scroll callbacks, so keep this handler's identity stable.
  const loadOlderHistory = useCallback((): void => {
    if (!onLoadOlderHistory || loadingOlderHistory || historyLoading) return;
    const viewport = viewportRef.current;
    if (viewport) {
      historyAnchorRef.current = {
        ...captureHistoryScrollAnchor(
          rowVirtualizer.getVirtualItems(),
          viewport.scrollTop,
          rowVirtualizer.getTotalSize(),
        ),
        threadKey: scrollStateKey,
        cursor: historyCursor,
      };
      pinnedToEndRef.current = false;
      setPinnedToEnd(false);
    }
    void onLoadOlderHistory();
  }, [onLoadOlderHistory, loadingOlderHistory, historyLoading, rowVirtualizer, scrollStateKey, historyCursor]);

  const syncCanScrollToBottom = useCallback(() => {
    scrollObservationVersionRef.current += 1;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const currentScrollTop = viewport.scrollTop;
    const delta = currentScrollTop - previousScrollTopRef.current;
    const userScrolledTowardStart = delta < -1;
    const movedAwayFromEnd = userScrolledTowardStart && canScrollTranscriptViewportToBottom(viewport);
    if (movedAwayFromEnd && pinnedToEndRef.current) {
      cancelPendingScrollFrame();
      rowVirtualizer.cancelScroll();
    }
    const pendingAnchor = historyAnchorRef.current;
    if (pendingAnchor?.threadKey === scrollStateKey && pendingAnchor.cursor === historyCursor) {
      historyAnchorRef.current = {
        ...captureHistoryScrollAnchor(
          rowVirtualizer.getVirtualItems(),
          currentScrollTop,
          rowVirtualizer.getTotalSize(),
        ),
        threadKey: scrollStateKey,
        cursor: historyCursor,
      };
    }
    if (
      shouldLoadOlderHistory({
        hasMore: hasOlderHistory,
        loading: loadingOlderHistory || historyLoading,
        error: historyError,
        userIntent: userScrollIntentRef.current || !pinnedToEndRef.current,
        movingUp: userScrolledTowardStart,
        scrollTop: currentScrollTop,
      })
    ) {
      loadOlderHistory();
    }
    if (!indexedHistoryKey) {
      lastViewportAnchorRef.current = {
        threadKey: scrollStateKey,
        anchor: captureHistoryScrollAnchor(
          rowVirtualizer.getVirtualItems(),
          currentScrollTop,
          rowVirtualizer.getTotalSize(),
        ),
      };
    }
    previousScrollTopRef.current = currentScrollTop;
    syncTranscriptScrollState(movedAwayFromEnd || (userScrollIntentRef.current && delta !== 0), delta < 0);
    rememberTranscriptScrollState(scrollStateKeyRef.current);
  }, [
    cancelPendingScrollFrame,
    rememberTranscriptScrollState,
    rowVirtualizer,
    syncTranscriptScrollState,
    hasOlderHistory,
    loadingOlderHistory,
    historyLoading,
    historyError,
    loadOlderHistory,
    historyCursor,
    indexedHistoryKey,
    scrollStateKey,
  ]);

  const scheduleScrollToEnd = useCallback(
    (behavior: ScrollBehavior, expectedScrollObservationVersion?: number) => {
      cancelPendingScrollFrame();
      const scrollToEnd = () => {
        if (
          expectedScrollObservationVersion !== undefined &&
          scrollObservationVersionRef.current !== expectedScrollObservationVersion &&
          !pinnedToEndRef.current
        ) {
          return;
        }
        rowVirtualizer.scrollToEnd({ behavior });
        previousScrollTopRef.current = viewportRef.current?.scrollTop ?? previousScrollTopRef.current;
      };
      scrollToEnd();
      pendingScrollFrameRef.current = requestAnimationFrame(() => {
        pendingScrollFrameRef.current = null;
        scrollToEnd();
      });
    },
    [cancelPendingScrollFrame, rowVirtualizer],
  );
  const scheduleScrollToOffset = useCallback(
    (offset: number) => {
      cancelPendingScrollFrame();
      const scrollOffset = Math.max(0, offset);
      const scrollToOffset = () => {
        rowVirtualizer.scrollToOffset(scrollOffset, { behavior: "auto" });
        previousScrollTopRef.current = viewportRef.current?.scrollTop ?? scrollOffset;
      };
      scrollToOffset();
      pendingScrollFrameRef.current = requestAnimationFrame(() => {
        pendingScrollFrameRef.current = null;
        scrollToOffset();
      });
    },
    [cancelPendingScrollFrame, rowVirtualizer],
  );
  useLayoutEffect(() => {
    const anchor = historyAnchorRef.current;
    if (!anchor) return;
    if (anchor.threadKey !== scrollStateKey || historyError) {
      historyAnchorRef.current = null;
      return;
    }
    if (anchor.cursor === historyCursor) return;
    historyAnchorRef.current = null;
    if (pinnedToEndRef.current) return;
    const offset = restoreHistoryScrollAnchor(
      anchor,
      transcriptRows.map((row) => row.key),
      (index) => rowVirtualizer.getOffsetForIndex(index, "start")?.[0],
      rowVirtualizer.getTotalSize(),
    );
    setPinnedToEndState(false);
    scheduleScrollToOffset(offset);
  }, [
    historyCursor,
    historyError,
    scrollStateKey,
    transcriptRows,
    rowVirtualizer,
    scheduleScrollToOffset,
    setPinnedToEndState,
  ]);

  // Keep the visible message anchored when background history indexing attaches
  // older virtual slots above the live tail while the user has scrolled up.
  useLayoutEffect(() => {
    const previousKey = previousIndexedHistoryKeyRef.current;
    previousIndexedHistoryKeyRef.current = indexedHistoryKey;
    if (!indexedHistoryKey || previousKey === indexedHistoryKey) return;
    if (pinnedToEndRef.current) return;
    const saved = lastViewportAnchorRef.current;
    if (!saved || saved.threadKey !== scrollStateKey) return;
    lastViewportAnchorRef.current = null;
    const offset = restoreHistoryScrollAnchor(
      saved.anchor,
      transcriptRows.map((row) => row.key),
      (index) => rowVirtualizer.getOffsetForIndex(index, "start")?.[0],
      rowVirtualizer.getTotalSize(),
    );
    scheduleScrollToOffset(offset);
  }, [indexedHistoryKey, rowVirtualizer, scheduleScrollToOffset, scrollStateKey, transcriptRows]);

  const setViewportNode = useCallback((viewport: HTMLDivElement | null) => {
    viewportRef.current = viewport;
  }, []);
  const markUserScrollIntent = useCallback(
    (movingUp = false) => {
      pendingNavigationRef.current?.controller.abort();
      pendingNavigationRef.current = null;
      setSelectedNavigation(null);
      if (movingUp || !pinnedToEndRef.current) {
        cancelPendingScrollFrame();
        rowVirtualizer.cancelScroll();
      }
      if (movingUp) setPinnedToEndState(false);
      userScrollIntentRef.current = true;
      if (userScrollIntentTimeoutRef.current !== null) {
        window.clearTimeout(userScrollIntentTimeoutRef.current);
      }
      userScrollIntentTimeoutRef.current = window.setTimeout(() => {
        userScrollIntentRef.current = false;
        userScrollIntentTimeoutRef.current = null;
      }, 200);
    },
    [cancelPendingScrollFrame, rowVirtualizer, setPinnedToEndState],
  );
  const handleViewportWheelCapture = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      const viewport = viewportRef.current;
      if (!viewport || event.ctrlKey || !event.deltaY) return;
      const movingUp = event.deltaY < 0;
      if (
        movingUp &&
        nestedScrollConsumesUpwardGesture(event.target instanceof HTMLElement ? event.target : null, viewport)
      ) {
        return;
      }
      markUserScrollIntent(movingUp && (viewport.scrollTop > 0 || hasOlderHistory));
      if (
        shouldLoadOlderHistory({
          hasMore: hasOlderHistory,
          loading: historyLoading || loadingOlderHistory,
          error: historyError,
          userIntent: true,
          movingUp,
          scrollTop: viewport.scrollTop,
        })
      ) {
        loadOlderHistory();
      }
    },
    [markUserScrollIntent, hasOlderHistory, historyLoading, loadingOlderHistory, historyError, loadOlderHistory],
  );
  const handleViewportKeyDownCapture = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const viewport = viewportRef.current;
      if (!viewport || event.target !== viewport) return;
      const movingUp =
        event.key === "ArrowUp" ||
        event.key === "PageUp" ||
        event.key === "Home" ||
        (event.key === " " && event.shiftKey);
      if (!movingUp && !["ArrowDown", "PageDown", "End", " "].includes(event.key)) return;
      markUserScrollIntent(movingUp && (viewport.scrollTop > 0 || hasOlderHistory));
      if (
        shouldLoadOlderHistory({
          hasMore: hasOlderHistory,
          loading: historyLoading || loadingOlderHistory,
          error: historyError,
          userIntent: true,
          movingUp,
          scrollTop: viewport.scrollTop,
        })
      ) {
        loadOlderHistory();
      }
    },
    [markUserScrollIntent, hasOlderHistory, historyLoading, loadingOlderHistory, historyError, loadOlderHistory],
  );

  useEffect(
    () => () => {
      cancelPendingScrollFrame();
      if (userScrollIntentTimeoutRef.current !== null) {
        window.clearTimeout(userScrollIntentTimeoutRef.current);
        userScrollIntentTimeoutRef.current = null;
      }
    },
    [cancelPendingScrollFrame],
  );

  useLayoutEffect(() => {
    const key = scrollStateKeyRef.current;
    return () => {
      rememberTranscriptScrollState(key);
      if (pendingNavigationRef.current?.threadKey === key) {
        pendingNavigationRef.current.controller.abort();
        pendingNavigationRef.current = null;
      }
    };
  }, [rememberTranscriptScrollState, scrollStateKey]);

  useLayoutEffect(() => {
    if (restoredScrollStateKeyRef.current === scrollStateKey) {
      return;
    }
    restoredScrollStateKeyRef.current = scrollStateKey;
    lastFollowSignalRef.current = followSignal;
    lastTranscriptVersionRef.current = transcriptVersion;
    userScrollIntentRef.current = false;
    if (userScrollIntentTimeoutRef.current !== null) {
      window.clearTimeout(userScrollIntentTimeoutRef.current);
      userScrollIntentTimeoutRef.current = null;
    }

    const restorationAction = transcriptScrollRestorationAction({
      restoredState: transcriptScrollStateByKey.get(scrollStateKey),
      rowCount: transcriptRowsRef.current.length,
    });

    setPinnedToEndState(restorationAction.pinnedToEnd);
    reportCanScrollToBottom(
      restorationAction.kind === "offset" && !restorationAction.pinnedToEnd && transcriptRowsRef.current.length > 0,
    );
    if (restorationAction.kind === "end") {
      scheduleScrollToEnd("auto");
      return;
    }
    scheduleScrollToOffset(restorationAction.scrollOffset);
  }, [
    followSignal,
    reportCanScrollToBottom,
    scheduleScrollToEnd,
    scheduleScrollToOffset,
    scrollStateKey,
    setPinnedToEndState,
    transcriptVersion,
  ]);

  useLayoutEffect(() => {
    if (transcriptRows.length > 0) {
      return;
    }
    setPinnedToEndState(true);
    cancelPendingScrollFrame();
    reportCanScrollToBottom(false);
  }, [cancelPendingScrollFrame, reportCanScrollToBottom, setPinnedToEndState, transcriptRows.length]);

  useLayoutEffect(() => {
    const followChanged = lastFollowSignalRef.current !== followSignal;
    const transcriptChanged = lastTranscriptVersionRef.current !== transcriptVersion;
    lastFollowSignalRef.current = followSignal;
    lastTranscriptVersionRef.current = transcriptVersion;

    const followAction = transcriptFollowAction({
      followSignalChanged: followChanged,
      pinnedToEnd: pinnedToEndRef.current,
      scrollObservationVersion: scrollObservationVersionRef.current,
      transcriptChanged,
    });

    if (followAction.kind === "explicit") {
      pendingNavigationRef.current?.controller.abort();
      pendingNavigationRef.current = null;
      historyAnchorRef.current = null;
      setSelectedNavigation(null);
      setPinnedToEndState(true);
      reportCanScrollToBottom(false);
      scheduleScrollToEnd(followAction.behavior);
      return;
    }

    if (followAction.kind === "auto") {
      setPinnedToEndState(true);
      reportCanScrollToBottom(false);
      scheduleScrollToEnd(followAction.behavior, followAction.scrollObservationVersion);
    }
  }, [followSignal, reportCanScrollToBottom, scheduleScrollToEnd, setPinnedToEndState, transcriptVersion]);

  const virtualItems = rowVirtualizer.getVirtualItems();
  const findMatches = findOpen && findQuery ? findTranscriptMatches(transcriptRows, findQuery) : [];
  const effectiveFindMatchIndex =
    findMatches.length === 0 ? -1 : Math.min(Math.max(findMatchIndex, 0), findMatches.length - 1);
  const activeFindMatch: TranscriptFindMatch | null =
    effectiveFindMatchIndex >= 0 ? findMatches[effectiveFindMatchIndex] : null;
  const matchedFindRowIndices = new Set(findMatches.map((match) => match.rowIndex));
  const suppressAutoFollowScrollbar = transcriptHasActiveStreaming && pinnedToEnd;
  const navigationItems = buildTranscriptNavigation(transcriptRows);
  const selectedNavigationId = selectedNavigation?.threadKey === scrollStateKey ? selectedNavigation.id : null;
  const activeNavigationId =
    selectedNavigationId ??
    activeTranscriptNavigationId(navigationItems, rowVirtualizer.range?.startIndex ?? 0, pinnedToEnd);

  function jumpToFindMatch(match: TranscriptFindMatch | null): void {
    if (!match) {
      return;
    }
    cancelPendingScrollFrame();
    historyAnchorRef.current = null;
    scrollObservationVersionRef.current += 1;
    rowVirtualizer.cancelScroll();
    userScrollIntentRef.current = false;
    setPinnedToEndState(false);
    rowVirtualizer.scrollToIndex(match.rowIndex, { align: "center" });
  }

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }
    function handleWindowKeyDown(event: globalThis.KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "f") {
        if (!shouldInterceptTranscriptFind(event.target)) {
          return;
        }
        event.preventDefault();
        setFindOpen(true);
        requestAnimationFrame(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        });
        return;
      }
      if (findOpen && event.key === "Escape") {
        event.preventDefault();
        setFindOpen(false);
      }
    }
    window.addEventListener("keydown", handleWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
    };
  }, [findOpen]);

  const mountedRangeKey = virtualItems.map((item) => item.index).join(",");
  const activeFindRowIndex = activeFindMatch?.rowIndex ?? -1;
  const activeFindMatchInRow = activeFindMatch?.matchIndexInRow ?? -1;
  useEffect(() => {
    if (!findOpen || !findQuery) {
      return syncTranscriptFindHighlights(null, "", null);
    }
    const targetMatch =
      activeFindRowIndex >= 0 && activeFindMatchInRow >= 0
        ? {
            rowIndex: activeFindRowIndex,
            rowKey: "",
            matchIndexInRow: activeFindMatchInRow,
            start: 0,
            length: findQuery.length,
          }
        : null;
    return syncTranscriptFindHighlights(viewportRef.current, findQuery, targetMatch);
  }, [findOpen, findQuery, activeFindRowIndex, activeFindMatchInRow, mountedRangeKey]);

  function handleFindQueryChange(nextQuery: string): void {
    setFindQuery(nextQuery);
    setFindMatchIndex(0);
    if (!nextQuery) {
      return;
    }
    const nextMatches = findTranscriptMatches(transcriptRows, nextQuery);
    if (nextMatches.length > 0) {
      jumpToFindMatch(nextMatches[0]);
    }
  }

  function handleStepFind(delta: 1 | -1): void {
    const nextIndex = stepTranscriptFindIndex(effectiveFindMatchIndex, findMatches.length, delta);
    if (nextIndex < 0) {
      return;
    }
    setFindMatchIndex(nextIndex);
    jumpToFindMatch(findMatches[nextIndex]);
  }

  useLayoutEffect(() => {
    const pending = pendingNavigationRef.current;
    if (!pending || pending.threadKey !== scrollStateKey) return;
    const index = transcriptNavigationTarget(navigationItems, pending.id);
    if (index === null) return;
    pendingNavigationRef.current = null;
    rowVirtualizer.scrollToIndex(index, { align: "start", behavior: "auto" });
  }, [navigationItems, rowVirtualizer, scrollStateKey]);

  function jumpToMessage(id: string): void {
    const index = transcriptNavigationTarget(navigationItems, id);
    if (index === null && !onLoadNavigationMessage) return;
    cancelPendingScrollFrame();
    historyAnchorRef.current = null;
    scrollObservationVersionRef.current += 1;
    rowVirtualizer.cancelScroll();
    pendingNavigationRef.current?.controller.abort();
    userScrollIntentRef.current = false;
    setSelectedNavigation({ threadKey: scrollStateKey, id });
    setPinnedToEndState(false);
    setNavigationError(null);
    if (index !== null) {
      pendingNavigationRef.current = null;
      rowVirtualizer.scrollToIndex(index, { align: "start", behavior: "auto" });
      return;
    }
    const pending = { threadKey: scrollStateKey, id, controller: new AbortController() };
    pendingNavigationRef.current = pending;
    const isCancelled = () =>
      pendingNavigationRef.current !== pending || scrollStateKeyRef.current !== pending.threadKey;
    void onLoadNavigationMessage?.(id, isCancelled, pending.controller.signal).catch((error: unknown) => {
      if (isCancelled()) return;
      pendingNavigationRef.current = null;
      setNavigationError({ threadKey: scrollStateKey, message: (error as Error).message });
    });
  }

  return (
    <div className="relative min-h-0 flex-1">
      <TranscriptFindBar
        open={findOpen}
        query={findQuery}
        matchCount={findMatches.length}
        activeMatchIndex={effectiveFindMatchIndex}
        inputRef={findInputRef}
        onQueryChange={handleFindQueryChange}
        onNext={() => handleStepFind(1)}
        onPrevious={() => handleStepFind(-1)}
        onClose={() => setFindOpen(false)}
      />
      <TranscriptWorkingLiveRegion active={showWorkingIndicator} caption={workingStatus} />
      {navigationError?.threadKey === scrollStateKey && (
        <p role="alert" className="absolute left-8 top-2 z-30 rounded bg-popover px-3 py-2 text-sm">
          {navigationError.message}
        </p>
      )}
      <TranscriptHistoryControls
        hasMore={hasOlderHistory}
        loading={historyLoading}
        loadingOlder={loadingOlderHistory}
        error={historyError}
        onLoad={loadOlderHistory}
        onRetry={onRetryHistory}
      />
      <TranscriptNavigation
        key={`${scrollStateKey}:${historyLoading ? "loading" : "ready"}`}
        items={navigationItems}
        messages={messages}
        activeId={activeNavigationId}
        bottomInsetPx={bottomInsetPx}
        onSelect={jumpToMessage}
        history={
          navigationThreadId && !historyLoading
            ? { threadId: navigationThreadId, before: hasOlderHistory ? historyCursor : null }
            : undefined
        }
      />
      <ScrollArea
        className={cn("h-full", navigationItems.length > 0 && "ml-8")}
        viewportClassName="transcript-viewport"
        hideScrollbar={suppressAutoFollowScrollbar}
        onPointerDownCapture={() => markUserScrollIntent()}
        viewportProps={{
          onKeyDownCapture: handleViewportKeyDownCapture,
          onTouchStartCapture: () => markUserScrollIntent(),
          onWheelCapture: handleViewportWheelCapture,
        }}
        viewportRef={setViewportNode}
        onViewportScroll={syncCanScrollToBottom}
      >
        <main className="mx-auto w-full max-w-3xl px-4 pt-2">
          {/* The virtual range is contiguous. Let mounted rows reflow together
              while the virtualizer catches up with disclosure and streaming resizes. */}
          <div style={transcriptVirtualPadding(virtualItems, rowVirtualizer.getTotalSize())}>
            {virtualItems.map((virtualItem) => {
              const row = transcriptRows[virtualItem.index];
              if (!row) {
                return null;
              }
              const rowKey = String(virtualItem.key);
              const rowSpacing = transcriptRowSpacing(row);
              const isFindMatchedRow = matchedFindRowIndices.has(virtualItem.index);
              const isActiveFindRow = activeFindMatch?.rowIndex === virtualItem.index;
              return (
                <div
                  className={cn(
                    "flow-root",
                    rowSpacing,
                    isFindMatchedRow && "rounded-lg bg-primary/5 ring-1 ring-primary/25",
                    isActiveFindRow && "bg-primary/10 ring-primary/50",
                  )}
                  data-find-active={isActiveFindRow ? "true" : undefined}
                  data-find-match={isFindMatchedRow ? "true" : undefined}
                  data-index={virtualItem.index}
                  key={rowKey}
                  ref={rowVirtualizer.measureElement}
                >
                  <TranscriptVirtualContent
                    row={row}
                    workingStatus={workingStatus}
                    indexedHistory={indexedHistory}
                    skills={skills}
                    viewportRef={viewportRef}
                    virtualSize={virtualItem.size}
                    onReloadHistory={onRetryHistory}
                    onOpenSubagentsPanel={onOpenSubagentsPanel}
                    disclosureOpenByKey={disclosureOpenByKey}
                    onDisclosureOpenChange={setDisclosureOpen}
                  />
                </div>
              );
            })}
          </div>
        </main>
      </ScrollArea>
    </div>
  );
}

function TranscriptHistoryControls({
  hasMore,
  loading,
  loadingOlder,
  error,
  onLoad,
  onRetry,
}: {
  hasMore: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error?: string | null;
  onLoad: () => void;
  onRetry?: () => Promise<void>;
}): React.JSX.Element | null {
  if (!hasMore && !loading && !error) return null;
  const label = loading
    ? "Loading recent messages..."
    : loadingOlder
      ? "Loading older messages..."
      : "Load older messages";
  return (
    <div className="pointer-events-none absolute inset-x-10 top-1 z-10 flex justify-center">
      <div className="pointer-events-auto rounded-lg bg-background/95 px-2 py-1 text-sm text-muted-foreground">
        {error ? (
          <div role="alert" className="flex items-center gap-2">
            <span>{error}</span>
            <Button size="sm" variant="ghost" onClick={() => (hasMore ? onLoad() : void onRetry?.())}>
              Retry
            </Button>
            {hasMore && (
              <Button size="sm" variant="ghost" onClick={() => void onRetry?.()}>
                Reload recent
              </Button>
            )}
          </div>
        ) : (
          <Button size="sm" variant="ghost" disabled={loadingOlder || loading} onClick={onLoad}>
            {label}
          </Button>
        )}
      </div>
    </div>
  );
}

function TranscriptVirtualContent({
  row,
  workingStatus,
  indexedHistory,
  skills,
  viewportRef,
  virtualSize,
  onReloadHistory,
  onOpenSubagentsPanel,
  disclosureOpenByKey,
  onDisclosureOpenChange,
}: {
  row: TranscriptRow;
  workingStatus?: string;
  indexedHistory?: TranscriptHistoryIndex;
  skills: SkillDescriptor[];
  viewportRef: React.RefObject<HTMLDivElement | null>;
  virtualSize: number;
  onReloadHistory?: () => Promise<void>;
  onOpenSubagentsPanel?: () => void;
  disclosureOpenByKey: TranscriptDisclosureState;
  onDisclosureOpenChange: (key: string, open: boolean) => void;
}): React.JSX.Element {
  if (row.kind === "working") return <ThreadWorkingIndicator caption={workingStatus} />;
  if (row.kind === "history" && indexedHistory)
    return (
      <TranscriptHistoryBlock
        row={row}
        history={indexedHistory}
        skills={skills}
        viewportRef={viewportRef}
        placeholderItemSize={virtualSize / (row.end - row.start)}
        onReloadHistory={onReloadHistory}
        onOpenSubagentsPanel={onOpenSubagentsPanel}
      />
    );
  return (
    <TranscriptRowView
      row={row}
      skills={skills}
      disclosureOpenByKey={disclosureOpenByKey}
      onDisclosureOpenChange={onDisclosureOpenChange}
      onOpenSubagentsPanel={onOpenSubagentsPanel}
    />
  );
}

function TranscriptHistoryBlock({
  row,
  history,
  skills,
  viewportRef,
  placeholderItemSize,
  onReloadHistory,
  onOpenSubagentsPanel,
}: {
  row: Extract<TranscriptRow, { kind: "history" }>;
  history: TranscriptHistoryIndex;
  skills: SkillDescriptor[];
  viewportRef: React.RefObject<HTMLDivElement | null>;
  placeholderItemSize: number;
  onReloadHistory?: () => Promise<void>;
  onOpenSubagentsPanel?: () => void;
}): React.JSX.Element {
  const snapshot = useSyncExternalStore(history.cache.subscribe, history.cache.getSnapshot, history.cache.getSnapshot);
  useMountEffect(() => history.cache.retainRange(row.start, row.end));
  const [disclosures, setDisclosures] = useState<TranscriptDisclosureState>({});
  const onDisclosureOpenChange = useCallback((key: string, open: boolean) => {
    setDisclosures((previous) => setTranscriptDisclosureOpen(previous, key, open));
  }, []);
  const segments = sparseHistorySegments(row, snapshot.windows);
  return (
    <section aria-label={`Conversation entries ${row.start + 1} to ${row.end}`} data-history-start={row.start}>
      {segments.map((segment) =>
        segment.page ? (
          <HistoryPageRows
            key={`${segment.start}:${segment.end}`}
            thread={segment.page.thread}
            skills={skills}
            disclosures={disclosures}
            onDisclosureOpenChange={onDisclosureOpenChange}
            onOpenSubagentsPanel={onOpenSubagentsPanel}
          />
        ) : (
          <TranscriptHistoryGap
            key={`${segment.start}:${segment.end}`}
            start={segment.start}
            end={segment.end}
            history={history}
            viewportRef={viewportRef}
            error={snapshot.errors[`${segment.start}:${segment.end}`]}
            placeholderItemSize={placeholderItemSize}
            onReloadHistory={onReloadHistory}
          />
        ),
      )}
    </section>
  );
}

function HistoryPageRows({
  thread,
  skills,
  disclosures,
  onDisclosureOpenChange,
  onOpenSubagentsPanel,
}: {
  thread: import("@/types/roder").RoderThread;
  skills: SkillDescriptor[];
  disclosures: TranscriptDisclosureState;
  onDisclosureOpenChange: (key: string, open: boolean) => void;
  onOpenSubagentsPanel?: () => void;
}): React.JSX.Element {
  const rows = useMemo(() => buildTranscriptRows({ messages: messagesFromThread(thread) }), [thread]);
  return (
    <>
      {rows.map((row) => (
        <div key={row.key} className={transcriptRowSpacing(row)}>
          <TranscriptRowView
            row={row}
            skills={skills}
            disclosureOpenByKey={disclosures}
            onDisclosureOpenChange={onDisclosureOpenChange}
            onOpenSubagentsPanel={onOpenSubagentsPanel}
          />
        </div>
      ))}
    </>
  );
}

function TranscriptHistoryGap({
  start,
  end,
  history,
  viewportRef,
  error,
  placeholderItemSize,
  onReloadHistory,
}: {
  start: number;
  end: number;
  history: TranscriptHistoryIndex;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  error?: string;
  placeholderItemSize: number;
  onReloadHistory?: () => Promise<void>;
}): React.JSX.Element {
  const element = useRef<HTMLDivElement | null>(null);
  useMountEffect(() => {
    if (!element.current) return;
    let stopWatching: (() => void) | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          stopWatching ??= history.cache.watchRange(start, end);
        } else {
          stopWatching?.();
          stopWatching = undefined;
        }
      },
      { root: viewportRef.current, rootMargin: "400px" },
    );
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      stopWatching?.();
    };
  });
  return (
    <div
      ref={element}
      style={{ minHeight: (end - start) * placeholderItemSize }}
      className="flex items-center justify-center py-6 text-sm text-muted-foreground"
      aria-busy={!error}
    >
      {error ? (
        <div role="alert" className="max-w-sm text-center">
          <p>Could not load this section.</p>
          <Button variant="ghost" size="sm" onClick={() => history.cache.retry(start, end)}>
            Retry section
          </Button>
          {onReloadHistory ? (
            <Button variant="ghost" size="sm" onClick={() => void onReloadHistory()}>
              Reload history
            </Button>
          ) : null}
        </div>
      ) : (
        <span role="status">Loading this section…</span>
      )}
    </div>
  );
}

const TranscriptRowView = memo(function TranscriptRowView({
  disclosureOpenByKey,
  onDisclosureOpenChange,
  onOpenSubagentsPanel,
  row,
  skills,
}: {
  disclosureOpenByKey: TranscriptDisclosureState;
  onDisclosureOpenChange: (key: string, open: boolean) => void;
  onOpenSubagentsPanel?: () => void;
  row: TranscriptRow;
  skills: SkillDescriptor[];
}): React.JSX.Element | null {
  if (row.kind === "history") return null;
  if (row.kind === "working") {
    return <ThreadWorkingIndicator />;
  }

  if (row.kind === "subagentLifecycle") {
    return <SubagentLifecycleChip event={row.event} />;
  }

  return (
    <TranscriptEntryView
      disclosureOpenByKey={disclosureOpenByKey}
      onDisclosureOpenChange={onDisclosureOpenChange}
      onOpenSubagentsPanel={onOpenSubagentsPanel}
      row={row}
      skills={skills}
    />
  );
});

const TranscriptEntryView = memo(function TranscriptEntryView({
  disclosureOpenByKey,
  onDisclosureOpenChange,
  onOpenSubagentsPanel,
  row,
  skills,
}: {
  disclosureOpenByKey: TranscriptDisclosureState;
  onDisclosureOpenChange: (key: string, open: boolean) => void;
  onOpenSubagentsPanel?: () => void;
  row: TranscriptEntryRow;
  skills: SkillDescriptor[];
}): React.JSX.Element {
  const entry = row.entry;
  const message = entry.kind === "message" ? entry.message : undefined;
  const subagentMessages = subagentMessagesForMessage(message);
  const goalNotice = subagentMessages ? null : goalRuntimeMessageForMessage(message);
  const isPhaseMessage = message?.role === "assistant" && Boolean(message.phase && message.phase !== "final_answer");
  const getDisclosureControl = (key: string, defaultOpen = false) => ({
    onOpenChange: (open: boolean) => onDisclosureOpenChange(key, open),
    open: disclosureOpenByKey[key] ?? defaultOpen,
  });
  const rowDisclosureKey = row.disclosureKey;
  const disclosureControl = rowDisclosureKey
    ? getDisclosureControl(
        rowDisclosureKey,
        (entry.kind === "activityGroup" && Boolean(entry.live)) || entry.kind === "subagentGroup",
      )
    : {};
  const getEntryDisclosureControl =
    rowDisclosureKey && entry.kind === "activityGroup"
      ? (activityEntry: (typeof entry.entries)[number]) => {
          const nestedDisclosureKey = transcriptNestedDisclosureKey(rowDisclosureKey, activityEntry);
          return nestedDisclosureKey ? getDisclosureControl(nestedDisclosureKey) : {};
        }
      : undefined;

  return (
    <article
      className={cn(
        "text-foreground",
        message?.role === "user" && !subagentMessages && !goalNotice && "rounded-[14px] bg-card px-4 py-3 text-base",
      )}
    >
      {entry.kind === "activityGroup" ? (
        <ToolActivityGroup
          entries={entry.entries}
          live={entry.live}
          getEntryDisclosureControl={getEntryDisclosureControl}
          summary={entry.summary}
          {...disclosureControl}
        />
      ) : entry.kind === "subagentGroup" ? (
        <OrchestratorSubagentsCard
          messages={entry.messages}
          live={entry.live}
          onOpenSubagentsPanel={onOpenSubagentsPanel}
          {...disclosureControl}
        />
      ) : entry.kind === "readFileGroup" ? (
        <CompactToolGroup kind="readFile" messages={entry.messages} {...disclosureControl} />
      ) : entry.kind === "readSkillGroup" ? (
        <CompactToolGroup kind="readSkill" messages={entry.messages} {...disclosureControl} />
      ) : entry.kind === "searchGroup" ? (
        <CompactToolGroup kind="search" messages={entry.messages} {...disclosureControl} />
      ) : subagentMessages ? (
        <div className="space-y-2">
          {subagentMessages.map((delivery) => (
            <SubagentMessageCard
              key={delivery.id}
              message={delivery}
              skills={skills}
              {...getDisclosureControl(`${rowDisclosureKey}:subagent:${delivery.id}`)}
            />
          ))}
        </div>
      ) : goalNotice && rowDisclosureKey ? (
        <GoalRuntimeNotice notice={goalNotice} text={message?.text ?? ""} {...getDisclosureControl(rowDisclosureKey)} />
      ) : message?.role === "tool" ? (
        <ToolTimelineItem message={message} {...disclosureControl} />
      ) : isPhaseMessage ? (
        <PhaseMessage
          isStreaming={message.status === "streaming"}
          phase={message.phase}
          skills={skills}
          text={message.text || (message.status === "streaming" ? " " : "")}
        />
      ) : message?.role === "assistant" ? (
        <MessageContent
          isStreaming={message.status === "streaming"}
          skills={skills}
          text={message.text || (message.status === "streaming" ? " " : "")}
        />
      ) : (
        <UserMessageContent images={message?.images} skills={skills} text={message?.text ?? ""} />
      )}
    </article>
  );
});

function transcriptRowSpacing(row: TranscriptRow): string {
  if (row.kind === "history") return "";
  if (row.kind === "working" || row.kind === "subagentLifecycle") {
    return "py-1.5";
  }

  const message = row.entry.kind === "message" ? row.entry.message : undefined;
  const isPhaseMessage = message?.role === "assistant" && Boolean(message.phase && message.phase !== "final_answer");
  return cn(
    !row.entryIsTool && "py-1.5",
    isPhaseMessage && "py-2",
    row.entryIsTool && "py-0",
    row.entryIsTool && !row.previousIsTool && "pt-1.5",
    row.entryIsTool && !row.nextIsTool && "pb-1.5",
  );
}

export function estimateTranscriptRowSize(row: TranscriptRow | undefined): number {
  if (!row) {
    return 72;
  }
  if (row.kind === "history") return row.estimatedSize;
  if (row.kind === "working" || row.kind === "subagentLifecycle") {
    return 36;
  }
  if (row.entryIsTool) {
    return 36;
  }
  if (row.entry.kind === "subagentGroup") {
    return 72 + row.entry.messages.length * 64;
  }
  if (row.entry.kind === "message") {
    const deliveries = subagentMessagesForMessage(row.entry.message);
    if (deliveries) return deliveries.length * 164;
    if (goalRuntimeMessageForMessage(row.entry.message)) return 40;
  }
  if (row.entry.kind === "message" && row.entry.message.role === "user") {
    return 72;
  }
  return 120;
}

function ThreadWorkingIndicator({ caption }: { caption?: string }): React.JSX.Element {
  return (
    <div aria-hidden="true" className="flex h-8 items-center gap-2 text-base font-medium text-muted-foreground">
      <DotMatrixSpinner />
      <ShimmerText>{caption || "Working"}</ShimmerText>
    </div>
  );
}

function TranscriptWorkingLiveRegion({ active, caption }: { active: boolean; caption?: string }): React.JSX.Element {
  return (
    <output aria-live="polite" className="sr-only">
      {active ? caption || "Agent is working" : ""}
    </output>
  );
}
