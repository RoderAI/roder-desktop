/** What submitting a draft does while a run is active. */
export type BusySubmitAction = "queue" | "steer";

/**
 * Holding Shift inverts the preferred action. Steering needs a running turn, so any other busy
 * state (for example the queue still draining) always queues.
 */
export function resolveBusySubmitAction(options: {
  preferred: BusySubmitAction;
  inverted: boolean;
  canSteer: boolean;
}): BusySubmitAction {
  if (!options.canSteer) return "queue";
  if (!options.inverted) return options.preferred;
  return options.preferred === "queue" ? "steer" : "queue";
}
