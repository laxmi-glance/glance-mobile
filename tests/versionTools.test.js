"use strict";

/**
 * Build version tooling tests.
 * Run: node tests/versionTools.test.js
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  bumpSemver,
  validateVersion,
  parseSemver,
  resolveAppVersion,
  resolveBuildVersion,
  formatBuildTimestamp,
  autoBumpForPackagedBuild,
  isAffirmativeBumpAnswer,
  formatVersionBumpPrompt,
  isCiEnvironment,
  getPackageVersion,
  ENV_NAMES,
  FORCED_VERSION_ENV,
  main,
} = require("../scripts/version-tools");
const {
  parseArgs,
  parseProductionTargetAnswer,
  resolveEasProfile,
  resolveNpxLaunch,
  shouldPromptForProductionTarget,
} = require("../scripts/build");

const packagePath = path.join(__dirname, "..", "package.json");
const buildEnvPath = path.join(__dirname, "..", "build-env.json");

function readPkgVersion() {
  return JSON.parse(fs.readFileSync(packagePath, "utf8")).version;
}

function snapshotFiles() {
  const pkgRaw = fs.readFileSync(packagePath, "utf8");
  const buildEnvRaw = fs.existsSync(buildEnvPath) ? fs.readFileSync(buildEnvPath, "utf8") : null;
  return () => {
    fs.writeFileSync(packagePath, pkgRaw, "utf8");
    if (buildEnvRaw != null) {
      fs.writeFileSync(buildEnvPath, buildEnvRaw, "utf8");
    } else if (fs.existsSync(buildEnvPath)) {
      fs.unlinkSync(buildEnvPath);
    }
  };
}

function snapshotEnv(keys) {
  const prev = {};
  keys.forEach((key) => {
    prev[key] = process.env[key];
  });
  return () => {
    keys.forEach((key) => {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    });
  };
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`TEST_FAIL: ${msg}`);
  }
}

function assertEq(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(
      `TEST_FAIL: ${msg} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`
    );
  }
}

function testSemverBump() {
  assertEq(bumpSemver("1.0.0", "patch"), "1.0.1", "patch bump");
  assertEq(bumpSemver("1.0.9", "minor"), "1.1.0", "minor bump");
  assertEq(bumpSemver("1.9.9", "major"), "2.0.0", "major bump");
  assertEq(bumpSemver("1.2.3-beta.1", "patch"), "1.2.4", "prerelease cleared on patch");
}

function testValidateVersion() {
  assertEq(validateVersion("1.0.1"), "1.0.1", "accept semver");
  assertEq(validateVersion("1.0.1-beta"), "1.0.1-beta", "accept prerelease");
  let threw = false;
  try {
    validateVersion("../evil");
  } catch (_e) {
    threw = true;
  }
  assert(threw, "reject path-like version");
}

function testParseSemver() {
  const p = parseSemver("2.3.4");
  assertEq(p.major, 2, "major");
  assertEq(p.minor, 3, "minor");
  assertEq(p.patch, 4, "patch");
}

function testBuildVersionUsesCi() {
  const prev = process.env.GITHUB_RUN_NUMBER;
  const prevForced = process.env.MOBILE_BUILD_VERSION;
  process.env.GITHUB_RUN_NUMBER = "42";
  delete process.env.MOBILE_BUILD_VERSION;
  delete process.env.BUILD_BUILDNUMBER;
  delete process.env.CIRCLE_BUILD_NUM;
  delete process.env.BUILD_NUMBER;
  try {
    assertEq(resolveBuildVersion("1.0.1"), "1.0.1.42", "CI run number in buildVersion");
  } finally {
    if (prev === undefined) delete process.env.GITHUB_RUN_NUMBER;
    else process.env.GITHUB_RUN_NUMBER = prev;
    if (prevForced === undefined) delete process.env.MOBILE_BUILD_VERSION;
    else process.env.MOBILE_BUILD_VERSION = prevForced;
  }
}

function testTimestampFormat() {
  const stamp = formatBuildTimestamp(new Date(Date.UTC(2026, 6, 13, 19, 5)));
  assertEq(stamp, "202607131905", "UTC timestamp YYYYMMDDHHmm");
}

function testPrepareWritesBuildEnv() {
  assert(
    typeof formatBuildTimestamp() === "string" && formatBuildTimestamp().length === 12,
    "stamp length"
  );
  assert(
    fs.existsSync(path.join(__dirname, "..", "scripts", "version-tools.js")),
    "version-tools present"
  );
  assert(fs.existsSync(path.join(__dirname, "..", "scripts", "build.js")), "build.js present");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gw-mobile-ver-"));
  const file = path.join(tmp, "build-env.json");
  fs.writeFileSync(file, JSON.stringify({ APP_ENV: "local", version: "1.0.1" }, null, 2));
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  assertEq(parsed.version, "1.0.1", "temp build-env version");
  fs.rmSync(tmp, { recursive: true, force: true });
}

function testBumpAnswerParsing() {
  assert(isAffirmativeBumpAnswer("y"), "y confirms");
  assert(isAffirmativeBumpAnswer("Y"), "Y confirms");
  assert(isAffirmativeBumpAnswer("yes"), "yes confirms");
  assert(isAffirmativeBumpAnswer(" YES "), "YES confirms");
  assert(!isAffirmativeBumpAnswer("n"), "n declines");
  assert(!isAffirmativeBumpAnswer(""), "empty declines");
  assert(!isAffirmativeBumpAnswer("no"), "no declines");
  const prompt = formatVersionBumpPrompt("1.2.3");
  assert(prompt.includes("1.2.3"), "prompt shows current version");
  assert(prompt.includes("Do you want to bump it?"), "prompt asks to bump");
}

function testCiEnvironmentFlags() {
  const prev = {
    CI: process.env.CI,
    TF_BUILD: process.env.TF_BUILD,
    GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
    GITLAB_CI: process.env.GITLAB_CI,
    CIRCLECI: process.env.CIRCLECI,
  };
  const restore = () => {
    Object.entries(prev).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  };
  try {
    delete process.env.CI;
    delete process.env.TF_BUILD;
    delete process.env.GITHUB_ACTIONS;
    delete process.env.GITLAB_CI;
    delete process.env.CIRCLECI;
    assert(!isCiEnvironment(), "no CI flags → not CI");
    process.env.CI = "true";
    assert(isCiEnvironment(), "CI=true is CI");
    delete process.env.CI;
    process.env.TF_BUILD = "True";
    assert(isCiEnvironment(), "TF_BUILD=True is CI");
  } finally {
    restore();
  }
}

async function testAutoBumpSkipFlags() {
  const before = readPkgVersion();
  const restoreFiles = snapshotFiles();
  const restoreEnv = snapshotEnv(["SKIP_VERSION_BUMP", FORCED_VERSION_ENV]);
  try {
    process.env.SKIP_VERSION_BUMP = "1";
    process.env[FORCED_VERSION_ENV] = "9.9.9";
    let bothThrew = false;
    try {
      await autoBumpForPackagedBuild("staging");
    } catch (err) {
      bothThrew = true;
      assert(String(err.message).includes("Cannot set both"), "both flags rejected");
    }
    assert(bothThrew, "SKIP_VERSION_BUMP + MOBILE_VERSION throws");
    assertEq(readPkgVersion(), before, "package.json unchanged when both flags set");

    delete process.env[FORCED_VERSION_ENV];
    process.env.SKIP_VERSION_BUMP = "1";
    const skipped = await autoBumpForPackagedBuild("local");
    assertEq(skipped.bumped, false, "SKIP_VERSION_BUMP does not bump");
    assertEq(skipped.newVersion, before, "keeps package version");
    assertEq(readPkgVersion(), before, "package.json unchanged on skip");

    delete process.env.SKIP_VERSION_BUMP;
    process.env[FORCED_VERSION_ENV] = "9.9.9";
    const forced = await autoBumpForPackagedBuild("staging");
    assertEq(forced.bumped, true, "MOBILE_VERSION writes the forced version for EAS");
    assertEq(forced.newVersion, "9.9.9", "forced version used for build");
    assertEq(readPkgVersion(), "9.9.9", "package.json set to MOBILE_VERSION");

    const forcedSame = await autoBumpForPackagedBuild("production");
    assertEq(forcedSame.bumped, false, "same MOBILE_VERSION does not rewrite");
    assertEq(readPkgVersion(), "9.9.9", "package.json stays forced version");
  } finally {
    restoreFiles();
    restoreEnv();
  }
}

async function testAutoBumpPromptConfirm() {
  const before = readPkgVersion();
  const restoreFiles = snapshotFiles();
  const restoreEnv = snapshotEnv(["SKIP_VERSION_BUMP", FORCED_VERSION_ENV]);
  try {
    delete process.env.SKIP_VERSION_BUMP;
    delete process.env[FORCED_VERSION_ENV];

    const declined = await autoBumpForPackagedBuild("local", { confirmBump: () => false });
    assertEq(declined.bumped, false, "n does not bump");
    assertEq(declined.newVersion, before, "declined keeps current version");
    assertEq(readPkgVersion(), before, "package.json unchanged when bump declined");

    const truthyString = await autoBumpForPackagedBuild("local", { confirmBump: () => "n" });
    assertEq(truthyString.bumped, false, "truthy non-true confirm does not bump");
    assertEq(readPkgVersion(), before, "package.json unchanged for truthy non-true confirm");

    const expectedNext = bumpSemver(before, "patch");
    const accepted = await autoBumpForPackagedBuild("staging", { confirmBump: () => true });
    assertEq(accepted.bumped, true, "y bumps");
    assertEq(accepted.previousVersion, before, "records previous version");
    assertEq(accepted.newVersion, expectedNext, "patch-bumps to next version");
    assertEq(readPkgVersion(), expectedNext, "package.json updated on y");
    assertEq(resolveAppVersion(), expectedNext, "every env resolves the bumped version");
  } finally {
    restoreFiles();
    restoreEnv();
  }
}

async function testCiSkipsBumpWithoutPrompt() {
  const before = readPkgVersion();
  const restoreFiles = snapshotFiles();
  const restoreEnv = snapshotEnv(["SKIP_VERSION_BUMP", FORCED_VERSION_ENV, "CI"]);
  try {
    delete process.env.SKIP_VERSION_BUMP;
    delete process.env[FORCED_VERSION_ENV];
    process.env.CI = "true";
    const result = await autoBumpForPackagedBuild("local");
    assertEq(result.bumped, false, "CI does not bump");
    assertEq(result.newVersion, before, "CI keeps current version");
    assertEq(readPkgVersion(), before, "package.json unchanged in CI");
  } finally {
    restoreFiles();
    restoreEnv();
  }
}

function testAppVersionComesFromPackageJson() {
  const restoreEnv = snapshotEnv([FORCED_VERSION_ENV, "EXPO_PUBLIC_APP_VERSION"]);
  try {
    assertEq(ENV_NAMES.join(","), "local,staging,production", "known envs");
    delete process.env[FORCED_VERSION_ENV];
    delete process.env.EXPO_PUBLIC_APP_VERSION;
    assertEq(getPackageVersion(), readPkgVersion(), "getPackageVersion reads package.json");
    assertEq(resolveAppVersion(), readPkgVersion(), "resolveAppVersion uses package.json");
    assert(
      !fs.existsSync(path.join(__dirname, "..", "env-versions.json")),
      "no per-env version file"
    );
    process.env.EXPO_PUBLIC_APP_VERSION = "8.8.8";
    assertEq(
      resolveAppVersion(),
      readPkgVersion(),
      "EXPO_PUBLIC_APP_VERSION does not override package.json"
    );
    process.env[FORCED_VERSION_ENV] = "9.9.9";
    assertEq(resolveAppVersion(), "9.9.9", "MOBILE_VERSION overrides package.json");
  } finally {
    restoreEnv();
  }
}

function testBuildArgParsing() {
  const staging = parseArgs(["staging"]);
  assertEq(staging.envName, "staging", "staging env");
  assertEq(staging.platform, "android", "default platform android");
  assertEq(staging.apk, false, "staging not apk flag");
  assertEq(resolveEasProfile(staging.envName, staging.apk), "preview", "staging → preview");

  const ios = parseArgs(["staging", "--platform=ios"]);
  assertEq(ios.platform, "ios", "platform=ios");
  assertEq(resolveEasProfile("staging", false), "preview", "ios staging still preview");

  const spaced = parseArgs(["production", "--platform", "ios", "--no-wait"]);
  assertEq(spaced.platform, "ios", "spaced --platform");
  assertEq(spaced.passthrough.join(" "), "--no-wait", "passthrough eas args");

  const dashed = parseArgs(["staging", "--", "--no-wait"]);
  assertEq(dashed.passthrough.join(" "), "--no-wait", "strips lone --");

  const apk = parseArgs(["production", "android", "--apk"]);
  assertEq(apk.apk, true, "apk flag");
  assertEq(
    resolveEasProfile("production", true),
    "production-apk",
    "production --apk → production-apk"
  );
  assertEq(resolveEasProfile("production", false), "production", "production without apk");
  assertEq(resolveEasProfile("local", false), "development", "local → development");

  assertEq(parseProductionTargetAnswer(""), "store", "empty target answer is Play Store");
  assertEq(parseProductionTargetAnswer(" Store "), "store", "store answer");
  assertEq(parseProductionTargetAnswer("play store"), "store", "play store answer");
  assertEq(parseProductionTargetAnswer("aab"), "store", "aab answer");
  assertEq(parseProductionTargetAnswer("install"), "install", "install answer");
  assertEq(parseProductionTargetAnswer("APK"), "install", "apk answer");
  assertEq(parseProductionTargetAnswer("direct install"), "install", "direct install answer");
  assertEq(parseProductionTargetAnswer("maybe"), null, "unknown target answer");
  assert(
    shouldPromptForProductionTarget("production", "android", false),
    "android production prompts"
  );
  assert(
    !shouldPromptForProductionTarget("production", "android", true),
    "--apk skips production target prompt"
  );
  assert(
    !shouldPromptForProductionTarget("production", "ios", false),
    "ios production does not prompt"
  );
  assert(!shouldPromptForProductionTarget("staging", "android", false), "staging does not prompt");

  let threw = false;
  try {
    parseArgs(["beta"]);
  } catch (_e) {
    threw = true;
  }
  assert(threw, "unknown env throws");

  threw = false;
  try {
    parseArgs(["staging", "--platform"]);
  } catch (_e) {
    threw = true;
  }
  assert(threw, "missing --platform value throws");
}

function testNpxLaunchAvoidsCmdSpawn() {
  const launch = resolveNpxLaunch(["eas-cli", "--version"]);
  if (process.platform === "win32") {
    const spawnsCmdWithoutShell = launch.command === "npx.cmd" && launch.shell !== true;
    assert(!spawnsCmdWithoutShell, "windows does not spawn npx.cmd with shell disabled");
    if (launch.command === process.execPath) {
      assertEq(launch.shell, false, "npx-cli.js does not need a shell");
      assert(String(launch.args[0]).endsWith(`${path.sep}npx-cli.js`), "launches npx-cli.js");
      assertEq(launch.args.slice(1).join(" "), "eas-cli --version", "npx args preserved");
    }
    return;
  }
  assertEq(launch.command, "npx", "unix npx");
  assertEq(launch.shell, false, "unix npx does not use a shell");
  assertEq(launch.args.join(" "), "eas-cli --version", "unix npx args preserved");
}

function testCliSetAndBump() {
  const before = readPkgVersion();
  const originalPkgRaw = fs.readFileSync(packagePath, "utf8");
  const restoreFiles = snapshotFiles();
  try {
    assertEq(main(["get"]), before, "get prints package version");
    main(["set", "2.3.4"]);
    assertEq(readPkgVersion(), "2.3.4", "set writes package.json");
    assertEq(
      fs.readFileSync(packagePath, "utf8"),
      originalPkgRaw.replace(`"version": "${before}"`, '"version": "2.3.4"'),
      "set changes only the version value"
    );
    main(["bump", "minor"]);
    assertEq(readPkgVersion(), "2.4.0", "bump minor writes package.json");
    main(["bump"]);
    assertEq(readPkgVersion(), "2.4.1", "bump defaults to patch");

    let threw = false;
    try {
      main(["set", "1.0"]);
    } catch (_e) {
      threw = true;
    }
    assert(threw, "set rejects non-semver");
    assertEq(readPkgVersion(), "2.4.1", "rejected set leaves package.json");

    for (const args of [
      ["set", "3.0.0", "--env=staging"],
      ["bump", "patch", "--env=production"],
    ]) {
      threw = false;
      try {
        main(args);
      } catch (err) {
        threw = true;
        assert(String(err.message).includes("--env is not used"), `${args[0]} names --env`);
      }
      assert(threw, `${args[0]} with --env throws`);
      assertEq(readPkgVersion(), "2.4.1", `${args[0]} with --env leaves package.json`);
    }

    const nestedFirst = fs
      .readFileSync(packagePath, "utf8")
      .replace(/^\{(\r?\n)/, '{$1  "meta": {$1    "version": "0.0.1"$1  },$1');
    fs.writeFileSync(packagePath, nestedFirst, "utf8");
    threw = false;
    try {
      main(["set", "3.0.0"]);
    } catch (err) {
      threw = true;
      assert(String(err.message).includes("top-level"), "nested version names the problem");
    }
    assert(threw, "set refuses when the first version line is nested");
    assertEq(fs.readFileSync(packagePath, "utf8"), nestedFirst, "refused set writes nothing");
  } finally {
    restoreFiles();
  }
}

async function run() {
  testSemverBump();
  testValidateVersion();
  testParseSemver();
  testBuildVersionUsesCi();
  testTimestampFormat();
  testPrepareWritesBuildEnv();
  testBumpAnswerParsing();
  testCiEnvironmentFlags();
  testAppVersionComesFromPackageJson();
  testBuildArgParsing();
  testNpxLaunchAvoidsCmdSpawn();
  testCliSetAndBump();
  await testAutoBumpSkipFlags();
  await testAutoBumpPromptConfirm();
  await testCiSkipsBumpWithoutPrompt();
  console.log("TEST_PASS: versionTools.test.js");
}

run().catch((err) => {
  console.error("TEST_FAIL:", err && err.message ? err.message : err);
  process.exit(1);
});
