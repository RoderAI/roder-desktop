import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SubmitOrStopButton } from "../src/components/composer-bottom-bar";
import { resolveBusySubmitAction } from "../src/lib/busy-submit";

test("Shift flips the preferred busy submit action between queue and steer", () => {
  expect(resolveBusySubmitAction({ preferred: "queue", inverted: false, canSteer: true })).toBe("queue");
  expect(resolveBusySubmitAction({ preferred: "queue", inverted: true, canSteer: true })).toBe("steer");
  expect(resolveBusySubmitAction({ preferred: "steer", inverted: false, canSteer: true })).toBe("steer");
  expect(resolveBusySubmitAction({ preferred: "steer", inverted: true, canSteer: true })).toBe("queue");
});

test("busy submit falls back to queue when there is no running turn to steer", () => {
  expect(resolveBusySubmitAction({ preferred: "steer", inverted: false, canSteer: false })).toBe("queue");
  expect(resolveBusySubmitAction({ preferred: "queue", inverted: true, canSteer: false })).toBe("queue");
});

function renderButton(props: Partial<React.ComponentProps<typeof SubmitOrStopButton>>): string {
  return renderToStaticMarkup(
    React.createElement(SubmitOrStopButton, {
      busy: true,
      canSubmit: true,
      onSubmit: () => undefined,
      onStop: () => undefined,
      ...props,
    }),
  );
}

test("the busy submit button names the action it will take", () => {
  const queue = renderButton({ busyAction: "queue" });
  expect(queue).toContain('aria-label="Queue message"');
  expect(queue).toContain(">Queue<");

  const steer = renderButton({ busyAction: "steer" });
  expect(steer).toContain('aria-label="Steer running turn"');
  expect(steer).toContain(">Steer<");
});

test("the idle submit button stays an unlabeled send arrow", () => {
  const idle = renderButton({ busy: false });
  expect(idle).toContain('aria-label="Send message"');
  expect(idle).not.toContain(">Queue<");
});
