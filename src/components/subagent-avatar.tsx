import { Bot } from "lucide-react";
import { ownerAccent } from "@/components/swarm/swarm-ui-format";
import { cn } from "@/lib/utils";

/** Theme-aware subagent badge seeded deterministically by handle or title. */
export function SubagentAvatar({ seed, className }: { seed: string; className?: string }): React.JSX.Element {
  const accent = ownerAccent(seed);
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md ring-1 ring-inset",
        accent.badgeClass,
        className,
      )}
      aria-hidden="true"
    >
      <Bot className="size-3.5" />
    </span>
  );
}
