import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildTree } from "../src/proof/tree.ts";
import { judgeWatcher, runWatcher, type WatcherResult } from "../src/proof/watcher.ts";

const SNAPSHOT = fileURLToPath(new URL("../proof/node-casbin/", import.meta.url));
const down: WatcherResult = { returned: false, caught: false, crashed: false, saved: [], memory: [] };

describe("proof watcher", () => {
  let tmp = "";

  before(() => {
    tmp = mkdtempSync(join(tmpdir(), "proof-watcher-"));
  });

  after(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test("PR 56 addPolicy with watcher is proven", async () => {
    const out = join(tmp, "pr56");
    const old = await runWatcher(buildTree(56, "old", out), "addPolicy", "watcher");
    const now = await runWatcher(buildTree(56, "new", out), "addPolicy", "watcher");
    assert.deepEqual(
      { returned: old.returned, crashed: old.crashed, caught: old.caught },
      { returned: true, crashed: true, caught: false },
    );
    assert.deepEqual(
      { caught: now.caught, crashed: now.crashed, returned: now.returned },
      { caught: true, crashed: false, returned: false },
    );
    assert.ok(now.saved.some((rule) => rule.join() === "bob,data2,write"));
    assert.ok(!now.memory.some((rule) => rule.join() === "bob,data2,write"));
    assert.equal(judgeWatcher(old, now).proven, true);
  });

  test("PR 55 addPolicy with watcherEx is proven", async () => {
    const out = join(tmp, "pr55");
    const old = await runWatcher(buildTree(55, "old", out), "addPolicy", "watcherEx");
    const now = await runWatcher(buildTree(55, "new", out), "addPolicy", "watcherEx");
    assert.equal(judgeWatcher(old, now).proven, true);
  });

  test("PR 28 updatePolicy with watcher is not proven", async () => {
    const out = join(tmp, "pr28");
    const old = await runWatcher(buildTree(28, "old", out), "updatePolicy", "watcher");
    const now = await runWatcher(buildTree(28, "new", out), "updatePolicy", "watcher");
    assert.equal(old.returned && old.crashed, true);
    assert.equal(now.returned && now.crashed, true);
    assert.equal(judgeWatcher(old, now).proven, false);
  });

  test("PR 57 addPoliciesEx with watcher is proven", async () => {
    const out = join(tmp, "pr57");
    const old = await runWatcher(buildTree(57, "old", out), "addPoliciesEx", "watcher");
    const now = await runWatcher(buildTree(57, "new", out), "addPoliciesEx", "watcher");
    assert.equal(judgeWatcher(old, now).proven, true);
  });

  test("PR 57 addPoliciesEx with watcherEx is not proven, the old code already catches it", async () => {
    const out = join(tmp, "pr57ex");
    const old = await runWatcher(buildTree(57, "old", out), "addPoliciesEx", "watcherEx");
    const now = await runWatcher(buildTree(57, "new", out), "addPoliciesEx", "watcherEx");
    assert.equal(old.caught, true);
    assert.equal(judgeWatcher(old, now).proven, false);
  });

  test("a changed snapshot byte is refused", () => {
    const copy = join(tmp, "copy");
    cpSync(SNAPSHOT, copy, { recursive: true });
    appendFileSync(join(copy, "common", "src", "index.ts"), "\n");
    assert.throws(
      () => buildTree(56, "old", join(tmp, "changed"), copy),
      /is not the file from git/,
    );
  });

  test("a snapshot whose sha256.json misses one entry is refused", () => {
    const copy = join(tmp, "missing-hash");
    cpSync(SNAPSHOT, copy, { recursive: true });
    const hashes: Record<string, string> = JSON.parse(readFileSync(join(copy, "sha256.json"), "utf8"));
    delete hashes["common/src/index.ts"];
    writeFileSync(join(copy, "sha256.json"), JSON.stringify(hashes));
    assert.throws(
      () => buildTree(56, "old", join(tmp, "missing"), copy),
      /is not the file from git/,
    );
  });

  test("an unknown PR throws and names it", () => {
    assert.throws(() => buildTree(999, "new", join(tmp, "unknown")), /999/);
  });

  test("judgeWatcher: old did not crash, not proven", () => {
    const old = { ...down, returned: true };
    const now = { ...down, caught: true };
    assert.equal(judgeWatcher(old, now).proven, false);
  });

  test("judgeWatcher: new crashed too, not proven", () => {
    const old = { ...down, returned: true, crashed: true };
    const now = { ...down, returned: true, crashed: true };
    assert.equal(judgeWatcher(old, now).proven, false);
  });
});
