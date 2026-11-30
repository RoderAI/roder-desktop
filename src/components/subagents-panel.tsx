import { SwarmPanel } from "@/components/swarm/swarm-panel";

type SubagentsPanelProps = {
  threadId: string;
};

export function SubagentsPanel({ threadId }: SubagentsPanelProps): React.JSX.Element {
  return <SwarmPanel threadId={threadId} />;
}
