import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { AppShellProvider, type AppShellContextValue } from "@/components/app-shell-context";
import { ComputersPage } from "@/components/computers-page";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { useRoderStore } from "@/stores/roder-store";
import type { RoderThread } from "@/types/roder";
import { noop, noopAsync, threads as baseThreads } from "./fixtures";

const meta = { title: "Desktop/Computers", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const now = Date.now();
const template = baseThreads[0]!;

function fixtureThread(
  id: string,
  cwd: string,
  minutesAgo: number,
  runner?: RoderThread["runner"],
  running = false,
): RoderThread {
  return {
    ...template,
    id,
    name: id,
    preview: id,
    cwd,
    updatedAt: now - minutesAgo * 60_000,
    status: { type: running ? "running" : "idle", activeTurnId: null, activeFlags: [] },
    runner: runner ?? null,
  };
}

const devBox = { id: "m-dev", name: "dev-box", providerId: "ssh", workspace: "/home/pz/w" };
const sandbox = { id: "m-sb", name: "gpu-sandbox", providerId: "blaxel", workspace: "/workspace" };
const tailnet = { id: "m-ts", name: "mac-mini", providerId: "tailscale", workspace: "/Users/pz/w" };

const fixtureThreads = [
  fixtureThread("Fix sidebar", "/Users/pz/w/roder-desktop", 3, undefined, true),
  fixtureThread("Cmd+K menu", "/Users/pz/w/roder-desktop", 41),
  fixtureThread("Bench run", "/Users/pz/w/bench", 180),
  fixtureThread("Linux build", "/home/pz/w/roder-desktop", 12, {
    providerId: "ssh",
    workspace: devBox.workspace,
    config: { machine_name: "dev-box" },
  }),
  fixtureThread("Train eval", "/workspace/bench", 60, { providerId: "blaxel", workspace: "gpu-sandbox" }, true),
  fixtureThread("Old sandbox", "/workspace/scratch", 2000, { providerId: "blaxel", workspace: "old-sandbox" }),
];

function ComputersStory(): React.JSX.Element {
  const [router] = useState(() => {
    useRoderStore.setState({ threads: fixtureThreads });
    useCloudMachinesStore.setState({
      machines: [devBox, sandbox, tailnet],
      localSsh: {
        installed: true,
        binaryPath: "/usr/bin/ssh",
        configPath: "~/.ssh/config",
        identityFiles: [],
        hosts: [
          { alias: "dev-box", hostName: "10.0.0.4", user: "pz", port: 22, identityFile: null, proxyJump: null },
          { alias: "build-server", hostName: "build.internal", user: "ci", port: 2222, identityFile: null, proxyJump: null },
        ],
      },
      error: "",
      busy: false,
      refresh: noopAsync,
    });
    const root = createRootRoute();
    const computers = createRoute({ getParentRoute: () => root, path: "computers", component: ComputersPage });
    const thread = createRoute({ getParentRoute: () => root, path: "threads/$threadId", component: () => null });
    return createRouter({
      routeTree: root.addChildren([computers, thread]),
      history: createMemoryHistory({ initialEntries: ["/computers"] }),
    });
  });
  return (
    <AppShellProvider value={{ newThreadInFolder: noop } as unknown as AppShellContextValue}>
      <RouterProvider router={router} />
    </AppShellProvider>
  );
}

export const Overview: Story = { render: () => <ComputersStory /> };
