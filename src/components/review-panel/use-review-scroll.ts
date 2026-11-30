import { useEffect, useRef, useState } from "react";
import type { ReviewFile } from "@/hooks/use-review-changes";
import { reviewActiveFilePath } from "@/lib/review-panel-ui";

export function useReviewScroll({
  reviewFiles,
  selectedPath,
  onSelectedPathChange,
}: {
  reviewFiles: ReviewFile[];
  selectedPath: string;
  onSelectedPathChange: (path: string) => void;
}) {
  const [diffScrollElement, setDiffScrollElement] = useState<HTMLElement | null>(null);
  const [nearbyDiffPaths, setNearbyDiffPaths] = useState<Set<string>>(() => new Set());
  const diffScrollRef = useRef<HTMLElement | null>(null);
  const [diffSections] = useState(() => new Map<string, HTMLElement>());
  const selectionSourceRef = useRef<"navigation" | "scroll" | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  // Section bounds in scroll-content coordinates, measured lazily and reused across scroll frames.
  const sectionBoundsRef = useRef<Map<string, { top: number; bottom: number }> | null>(null);
  const sectionResizeObserverRef = useRef<ResizeObserver | null>(null);

  function scrollToReviewFile(path: string): void {
    const section = diffSections.get(path);
    if (!section) {
      return;
    }
    section.scrollIntoView({ block: "start", behavior: "auto" });
  }

  function handleSelectedPathChange(path: string): void {
    selectionSourceRef.current = "navigation";
    onSelectedPathChange(path);
    scrollToReviewFile(path);
  }

  function setDiffSectionRef(path: string, section: HTMLElement | null): void {
    sectionBoundsRef.current = null;
    if (!sectionResizeObserverRef.current && typeof ResizeObserver !== "undefined") {
      sectionResizeObserverRef.current = new ResizeObserver(() => {
        sectionBoundsRef.current = null;
      });
    }
    const sectionResizeObserver = sectionResizeObserverRef.current;
    const previous = diffSections.get(path);
    if (previous) {
      sectionResizeObserver?.unobserve(previous);
    }
    if (section) {
      diffSections.set(path, section);
      sectionResizeObserver?.observe(section);
      return;
    }
    diffSections.delete(path);
  }

  useEffect(
    () => () => {
      sectionResizeObserverRef.current?.disconnect();
    },
    [],
  );

  function setDiffScrollNode(node: HTMLElement | null): void {
    diffScrollRef.current = node;
    setDiffScrollElement(node);
  }

  function setDiffPathNearViewport(path: string, nearViewport: boolean): void {
    setNearbyDiffPaths((current) => {
      if (current.has(path) === nearViewport) {
        return current;
      }
      const next = new Set(current);
      if (nearViewport) {
        next.add(path);
      } else {
        next.delete(path);
      }
      return next;
    });
  }

  function measureSectionBounds(scrollContainer: HTMLElement): Map<string, { top: number; bottom: number }> {
    const containerRect = scrollContainer.getBoundingClientRect();
    const offset = scrollContainer.scrollTop - containerRect.top;
    const bounds = new Map<string, { top: number; bottom: number }>();
    for (const [path, section] of diffSections) {
      const rect = section.getBoundingClientRect();
      bounds.set(path, { top: rect.top + offset, bottom: rect.bottom + offset });
    }
    return bounds;
  }

  function updateSelectedPathFromScroll(): void {
    const scrollContainer = diffScrollRef.current;
    if (!scrollContainer) {
      return;
    }
    sectionBoundsRef.current ??= measureSectionBounds(scrollContainer);
    const sectionBounds = sectionBoundsRef.current;
    const sections: Array<{ path: string; top: number; bottom: number }> = [];
    for (const file of reviewFiles) {
      const bounds = sectionBounds.get(file.path);
      if (bounds) {
        sections.push({ path: file.path, top: bounds.top, bottom: bounds.bottom });
      }
    }
    const viewportTop = scrollContainer.scrollTop;
    const nextPath = reviewActiveFilePath(
      sections,
      { top: viewportTop, bottom: viewportTop + scrollContainer.clientHeight },
      selectedPath,
    );
    if (nextPath && nextPath !== selectedPath) {
      selectionSourceRef.current = "scroll";
      onSelectedPathChange(nextPath);
    }
  }

  function handleDiffScroll(): void {
    if (scrollFrameRef.current !== null) {
      return;
    }
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      updateSelectedPathFromScroll();
    });
  }

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedPath) {
      return;
    }
    const source = selectionSourceRef.current;
    selectionSourceRef.current = null;
    if (source === "navigation" || source === "scroll") {
      return;
    }
    scrollToReviewFile(selectedPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scroll when selectedPath or files list updates
  }, [reviewFiles, selectedPath]);

  return {
    diffScrollElement,
    nearbyDiffPaths,
    handleDiffScroll,
    handleSelectedPathChange,
    setDiffPathNearViewport,
    setDiffScrollNode,
    setDiffSectionRef,
  };
}
