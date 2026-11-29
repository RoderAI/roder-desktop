import { expect, test } from "vitest";
import { buildComputerInventory, LOCAL_COMPUTER_KEY, unsavedSshHosts } from "../src/lib/computers";

function thread(id: string, cwd: string, updatedAt = 100, runner?: Record<string, unknown>, status = "idle") {
  return {
    id,
    cwd,
    updatedAt,
    status: { type: status, activeTurnId: null, activeFlags: [] },
    runner: runner as never,
  };
}

const devBox = { id: "m-dev", name: "dev-box", providerId: "ssh", workspace: "/home/pz" };
const sandbox = { id: "m-sb", name: "sandbox-1", providerId: "blaxel", workspace: "/workspace" };

test("lists this computer and saved machines even without threads", () => {
  const inventory = buildComputerInventory([], [devBox, sandbox], { localName: "MacBook" });
  expect(inventory.computers.map((computer) => [computer.key, computer.name, computer.machineId])).toEqual([
    [LOCAL_COMPUTER_KEY, "MacBook", undefined],
    ["remote:ssh:dev-box", "dev-box", "m-dev"],
    ["remote:blaxel:sandbox-1", "sandbox-1", "m-sb"],
  ]);
  expect(inventory.projects).toEqual([]);
});

test("groups threads by computer and project and finds cross-computer projects", () => {
  const threads = [
    thread("a", "/Users/pz/w/roder-desktop", 300, undefined, "running"),
    thread("b", "/Users/pz/w/roder-desktop", 200),
    thread("c", "/Users/pz/w/bench", 150),
    thread("d", "/home/pz/roder-desktop", 400, {
      providerId: "ssh",
      workspace: "/home/pz",
      config: { machine_name: "dev-box" },
    }),
    thread("e", "/workspace/unknown", 50, { providerId: "blaxel", workspace: "other-sandbox" }),
  ];
  const inventory = buildComputerInventory(threads, [devBox]);

  const local = inventory.computers.find((computer) => computer.key === LOCAL_COMPUTER_KEY)!;
  expect(local.threadCount).toBe(3);
  expect(local.runningCount).toBe(1);
  expect(local.projects.map((project) => [project.name, project.threads.map((entry) => entry.id)])).toEqual([
    ["roder-desktop", ["a", "b"]],
    ["bench", ["c"]],
  ]);

  const remote = inventory.computers.find((computer) => computer.key === "remote:ssh:dev-box")!;
  expect(remote.machineId).toBe("m-dev");
  expect(remote.projects.map((project) => project.path)).toEqual(["/home/pz/roder-desktop"]);

  const unsaved = inventory.computers.find((computer) => computer.providerId === "blaxel")!;
  expect(unsaved.machineId).toBeUndefined();

  expect(inventory.projects[0]!.name).toBe("roder-desktop");
  expect(inventory.projects[0]!.locations.map((location) => location.computerKey)).toEqual([
    LOCAL_COMPUTER_KEY,
    "remote:ssh:dev-box",
  ]);
});

test("unsaved SSH hosts skip wildcards and saved machines", () => {
  const host = (alias: string, hostName = alias) => ({
    alias,
    hostName,
    user: null,
    port: 22,
    identityFile: null,
    proxyJump: null,
  });
  expect(
    unsavedSshHosts([host("*"), host("dev-box"), host("gpu", "gpu.example.com")], [devBox]).map((h) => h.alias),
  ).toEqual(["gpu"]);
});

test("the /computers path renders as a full-page route", async () => {
  const { fullPageRouteForPathname } = await import("../src/lib/route-selection");
  expect(fullPageRouteForPathname("/computers")).toBe("computers");
  expect(fullPageRouteForPathname("/computers/")).toBe("computers");
});
