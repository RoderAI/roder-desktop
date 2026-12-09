import { expect, test } from "vitest";
import {
  hasNativeBrowserOverlay,
  nativeBrowserOverlayRef,
  subscribeNativeBrowserOverlays,
} from "../src/lib/native-browser-overlays";

test("native browser remains covered until the final overlapping overlay unmounts", () => {
  const states: boolean[] = [];
  const unsubscribe = subscribeNativeBrowserOverlays(() => states.push(hasNativeBrowserOverlay()));
  const releaseFirst = nativeBrowserOverlayRef({} as HTMLElement);
  const releaseSecond = nativeBrowserOverlayRef({} as HTMLElement);
  try {
    expect(states).toEqual([true]);
    releaseFirst?.();
    expect(hasNativeBrowserOverlay()).toBe(true);
    releaseSecond?.();
    expect(states).toEqual([true, false]);
  } finally {
    releaseFirst?.();
    releaseSecond?.();
    unsubscribe();
  }
});
