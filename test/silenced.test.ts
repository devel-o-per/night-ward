import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { silenced } from "../src/lib/silenced.ts";

const S9383 = "typescript:S9383";
const S2310 = "typescript:S2310";
const NAMED = "Replace the update of 'i' with a simpler form";

function check(rule: string, added: readonly string[], message = "", removed: readonly string[] = []): string {
    return silenced({ rule, message, added, removed }).verdict;
}

describe("silenced: typescript:S9383 void and handler forms", () => {
    test("silenced: a void keyword that starts a statement, an if body, an arrow body or a new line", () => {
        assert.equal(check(S9383, ["void f();"]), "silenced");
        assert.equal(check(S9383, ["if (a) void f();"]), "silenced");
        assert.equal(check(S9383, ["() => void f()"]), "silenced");
        assert.equal(check(S9383, ["x;", "  void f();"]), "silenced");
    });

    test("not silenced: a void in a type is not an operator", () => {
        assert.notEqual(check(S9383, ["const a: Promise<void> = f();"]), "silenced");
    });

    test("keeps the verdicts of arrow and block handlers", () => {
        assert.equal(check(S9383, ["p.catch((e) => log(e));"]), "real");
        assert.equal(check(S9383, ["p.catch(e => { log(e); });"]), "real");
        assert.equal(check(S9383, ["p.catch(() => {});"]), "silenced");
    });
});

describe("silenced: typescript:S9383", () => {
    test("silenced: void statements, including a chain on the next lines", () => {
        assert.equal(check(S9383, ["void this.watcher.update();"]), "silenced");
        assert.equal(check(S9383, ["void this.lock", "    .then(() => this.release())"]), "silenced");
    });

    test("silenced: a catch handler that only gives back a constant", () => {
        const line = "roleManager.addDomainMatchingFunc(keyMatchFunc).catch(() => undefined);";
        assert.equal(check(S9383, [line]), "silenced");
    });

    test("real: an awaited call to a function the fix also called before, and a handler that uses its error", () => {
        const before = ["this.watcherEx.updateForAddPolicies(sec, ptype, ...newRules);"];
        assert.equal(check(S9383, ["await this.watcherEx.updateForAddPolicies(sec, ptype, ...newRules);"], "", before), "real");
        assert.equal(check(S9383, ["await this.w.update(r);"], "", ["this.w.update(r);"]), "real");
        assert.equal(check(S9383, [".catch((error) => logPrint(String(error)))"]), "real");
    });

    test("unknown: a handler that is only a name, or one that ignores its input", () => {
        assert.equal(check(S9383, [".catch(onError)"]), "unknown");
        assert.equal(check(S9383, [".catch(() => logPrint('failed'))"]), "unknown");
    });

    test("silenced: an empty catch around an await, and each kind of comment", () => {
        assert.equal(check(S9383, ["try {", "    await x();", "} catch {}"]), "silenced");
        assert.equal(check(S9383, ["// NOSONAR"]), "silenced");
        assert.equal(check(S9383, ["// eslint-disable-next-line"]), "silenced");
        assert.equal(check(S9383, ["// @ts-expect-error"]), "silenced");
    });

    test("silenced: handlers judged by their body, also over several lines", () => {
        assert.equal(check(S9383, ["await p.catch(() => undefined);"]), "silenced");
        assert.equal(check(S9383, ["return p.catch(() => {});"]), "silenced");
        assert.equal(check(S9383, ["try { await p(); } catch (e) {", "}"]), "silenced");
        assert.equal(check(S9383, [".catch(() => {", "});"]), "silenced");
        assert.equal(check(S9383, [".catch((e) => { return undefined; })"]), "silenced");
        assert.equal(check(S9383, ["if (x) void p();"]), "silenced");
        assert.equal(check(S9383, ["p().then(done, () => undefined);"]), "silenced");
    });

    test("real: a multi-line handler that uses its error, and a catch block that throws it again", () => {
        assert.equal(check(S9383, [".catch((error: unknown) => {", "    logPrint(String(error));", "});"]), "real");
        assert.equal(check(S9383, ["try { await p(); } catch (e) {", "    log(e);", "    throw e;", "}"]), "real");
    });

    test("unknown: an added return of a constant, an await of another function, or only removed lines", () => {
        assert.equal(check(S9383, ["return true;"]), "unknown");
        assert.equal(check(S9383, ["await other();"], "", ["this.w.update(r);"]), "unknown");
        assert.equal(check(S9383, [], "", ["this.w.update(r);"]), "unknown");
    });

    test("a Promise<void> return type is not a void operator", () => {
        assert.equal(check(S9383, ["function f(): Promise<void> {"]), "unknown");
    });

    test("unknown when the added code matches no known pattern", () => {
        assert.equal(check(S9383, ["doSomething();"]), "unknown");
    });
});

describe("silenced: typescript:S2310", () => {
    test("silenced: an accumulator that subtracts its own variable", () => {
        assert.equal(check(S2310, ["i += stringLiteralEnd(s, i) - 1 - i;"], NAMED), "silenced");
        assert.equal(check(S2310, ["i += end - i;"], NAMED), "silenced");
        assert.equal(check(S2310, ["i += end - i - 1;"], NAMED), "silenced");
    });

    test("real: a different subtraction", () => {
        assert.equal(check(S2310, ["i += end - 1;"], NAMED), "real");
    });

    test("unknown: a message that names no variable, or a fix that adds no lines", () => {
        assert.equal(check(S2310, ["i += end - i;"], "no name here"), "unknown");
        assert.equal(check(S2310, [], NAMED), "unknown");
    });
});

describe("silenced: other rules and inputs", () => {
    test("suppression comments are silenced for any rule", () => {
        assert.equal(check("typescript:S1234", ["// @ts-ignore"]), "silenced");
    });

    test("other rules are real", () => {
        assert.equal(check("typescript:S1234", ["foo();"]), "real");
    });

    test("a fix that added no lines is unknown", () => {
        assert.equal(check(S9383, []), "unknown");
    });
});
