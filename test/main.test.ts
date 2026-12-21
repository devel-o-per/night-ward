import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../src/main.ts";

describe("parseArgs", () => {
    test("--drill with no flags uses the defaults", () => {
        const result = parseArgs(["--drill"]);
        assert.deepEqual(result, { ok: true, options: { mode: "drill", stateDir: "state/drill", stepMs: 1500 } });
    });

    test("--drill accepts --state and --step-ms", () => {
        const result = parseArgs(["--drill", "--state", "x/y", "--step-ms", "0"]);
        assert.deepEqual(result, { ok: true, options: { mode: "drill", stateDir: "x/y", stepMs: 0 } });
    });

    test("--plug-drill is accepted alone", () => {
        assert.deepEqual(parseArgs(["--plug-drill"]), { ok: true, options: { mode: "plug-drill" } });
    });

    test("--plug-drill with other arguments is an error", () => {
        const result = parseArgs(["--plug-drill", "--step-ms", "5"]);
        assert.equal(result.ok, false);
    });

    test("no arguments is an error", () => {
        assert.equal(parseArgs([]).ok, false);
    });

    test("an unknown mode is an error", () => {
        assert.equal(parseArgs(["--nope"]).ok, false);
    });

    test("an unknown flag is an error", () => {
        const result = parseArgs(["--drill", "--verbose"]);
        assert.deepEqual(result, { ok: false, error: "Unknown argument: --verbose" });
    });

    test("--step-ms 5abc is an error", () => {
        const result = parseArgs(["--drill", "--step-ms", "5abc"]);
        assert.deepEqual(result, { ok: false, error: "Invalid --step-ms value: 5abc" });
    });

    test("--step-ms -1 is an error", () => {
        assert.equal(parseArgs(["--drill", "--step-ms", "-1"]).ok, false);
    });

    test("--step-ms 1.5 is an error", () => {
        assert.equal(parseArgs(["--drill", "--step-ms", "1.5"]).ok, false);
    });

    test("--step-ms beyond the safe integer range is an error", () => {
        assert.equal(parseArgs(["--drill", "--step-ms", "99999999999999999999"]).ok, false);
    });

    test("--step-ms with no value is an error", () => {
        assert.deepEqual(parseArgs(["--drill", "--step-ms"]), { ok: false, error: "Missing value for --step-ms" });
    });

    test("--state with no value is an error", () => {
        assert.deepEqual(parseArgs(["--drill", "--state"]), { ok: false, error: "Missing value for --state" });
    });

    test("--state followed by another flag is an error", () => {
        assert.deepEqual(parseArgs(["--drill", "--state", "--step-ms", "5"]), { ok: false, error: "Missing value for --state" });
    });
});
