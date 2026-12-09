import { useId } from "react";
import { ChevronRight, CircleDot, Gauge, PencilLine, Play, Repeat2 } from "lucide-react";
import type { GoalRuntimeMessage, GoalRuntimeMessageKind } from "@/lib/goal-runtime-messages";
import { cn } from "@/lib/utils";

type GoalRuntimeNoticeProps = {
  notice: GoalRuntimeMessage;
  text: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const icons: Record<GoalRuntimeMessageKind, typeof Repeat2> = {
  continuation: Repeat2,
  resumed: Play,
  objectiveUpdated: PencilLine,
  budgetLimit: Gauge,
  status: CircleDot,
};

/** Compact stand-in for the goal runtime's synthetic user prompts. */
export function GoalRuntimeNotice({ notice, text, open, onOpenChange }: GoalRuntimeNoticeProps): React.JSX.Element {
  const bodyId = useId();
  const Icon = icons[notice.kind];
  return (
    <div className="text-sm text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        title={open ? "Hide goal prompt" : "Show goal prompt"}
        onClick={() => onOpenChange(!open)}
        className="group/goal flex min-h-7 max-w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="shrink-0 font-medium">{notice.label}</span>
        {notice.objective && (
          <span className="min-w-0 truncate font-normal text-muted-foreground/80">{notice.objective}</span>
        )}
        <ChevronRight
          aria-hidden="true"
          className={cn("size-3 shrink-0 opacity-0 group-hover/goal:opacity-100", open && "rotate-90 opacity-100")}
        />
      </button>
      {open && (
        <div
          id={bodyId}
          className="mt-1 max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted/30 px-3 py-2 font-normal leading-relaxed"
        >
          {text}
        </div>
      )}
    </div>
  );
}
