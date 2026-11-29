import { describe, expect, test, vi } from "vitest";
import { chooseProjectFolder } from "../src/lib/project-picker";

function chooser(platform: NodeJS.Platform, dialogResult: string | null = null) {
  return {
    platform,
    activeCwd: "/work/app",
    openNativeDialog: vi.fn<(defaultPath?: string) => Promise<string | null>>(async () => dialogResult),
    openCustomPicker: vi.fn<(activeCwd: string | undefined) => void>(),
    onPick: vi.fn<(path: string) => void>(),
  };
}

describe("choosing a new project folder", () => {
  test.each(["D:\\src\\app", "\\\\server\\share\\app"])("Windows picks %s from the native dialog", async (folder) => {
    const options = chooser("win32", folder);
    await chooseProjectFolder(options);
    expect(options.openNativeDialog).toHaveBeenCalledExactlyOnceWith("/work/app");
    expect(options.onPick).toHaveBeenCalledExactlyOnceWith(folder);
    expect(options.openCustomPicker).not.toHaveBeenCalled();
  });

  test("cancelling the Windows dialog does nothing", async () => {
    const options = chooser("win32", null);
    await chooseProjectFolder(options);
    expect(options.openNativeDialog).toHaveBeenCalledTimes(1);
    expect(options.onPick).not.toHaveBeenCalled();
    expect(options.openCustomPicker).not.toHaveBeenCalled();
  });

  test.each(["darwin", "linux"] as const)("%s opens the custom picker", async (platform) => {
    const options = chooser(platform);
    await chooseProjectFolder(options);
    expect(options.openCustomPicker).toHaveBeenCalledExactlyOnceWith("/work/app");
    expect(options.openNativeDialog).not.toHaveBeenCalled();
    expect(options.onPick).not.toHaveBeenCalled();
  });
});
