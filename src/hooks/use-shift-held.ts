import { useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** Tracks whether Shift is physically held, resetting when the window loses focus. */
export function useShiftHeld(): boolean {
  const [held, setHeld] = useState(false);

  useMountEffect(() => {
    const sync = (event: KeyboardEvent) => setHeld(event.shiftKey);
    const release = () => setHeld(false);
    window.addEventListener("keydown", sync, true);
    window.addEventListener("keyup", sync, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", sync, true);
      window.removeEventListener("keyup", sync, true);
      window.removeEventListener("blur", release);
    };
  });

  return held;
}
