const overlays = new Set<HTMLElement>();
const listeners = new Set<() => void>();

export function hasNativeBrowserOverlay(): boolean {
  return overlays.size > 0;
}

export function subscribeNativeBrowserOverlays(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// A WebContentsView is painted above the renderer, so CSS z-index cannot cover it.
export function nativeBrowserOverlayRef(element: HTMLElement | null): (() => void) | undefined {
  if (!element) return;
  const wasCovered = hasNativeBrowserOverlay();
  overlays.add(element);
  if (!wasCovered) listeners.forEach((listener) => listener());
  return () => {
    if (overlays.delete(element) && !hasNativeBrowserOverlay()) listeners.forEach((listener) => listener());
  };
}
