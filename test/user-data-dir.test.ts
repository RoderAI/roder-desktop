import { expect, test } from "vitest";
import { resolveUserDataDir, userDataDirEnv } from "../electron/main/user-data-dir";

const appData = "/Users/someone/Library/Application Support";

test("the release app keeps Electron's default profile, whatever the environment says", () => {
  expect(
    resolveUserDataDir({ env: { [userDataDirEnv]: "/tmp/elsewhere" }, appData, devApp: false, packagedDev: false }),
  ).toBeNull();
});

test("dev apps keep their own profiles", () => {
  expect(resolveUserDataDir({ env: {}, appData, devApp: true, packagedDev: false })).toBe(`${appData}/Roder Dev`);
  expect(resolveUserDataDir({ env: {}, appData, devApp: true, packagedDev: true })).toBe(`${appData}/Roder Dev Build`);
});

test("a dev app uses the profile named in the environment", () => {
  expect(
    resolveUserDataDir({
      env: { [userDataDirEnv]: " /tmp/roders-e2e/userData " },
      appData,
      devApp: true,
      packagedDev: false,
    }),
  ).toBe("/tmp/roders-e2e/userData");
});

test("a relative or empty override is ignored", () => {
  for (const value of ["", "  ", "relative/profile"]) {
    expect(resolveUserDataDir({ env: { [userDataDirEnv]: value }, appData, devApp: true, packagedDev: false })).toBe(
      `${appData}/Roder Dev`,
    );
  }
});
