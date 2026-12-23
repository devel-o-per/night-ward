import { createRequire } from "node:module";
import { join } from "node:path";

const DOWN = "the watcher is down";
const MODEL_TEXT = `[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = r.sub == p.sub && r.obj == p.obj && r.act == p.act
`;
const ENFORCER_METHODS = [
  "setWatcher",
  "setWatcherEx",
  "addPolicy",
  "addPolicies",
  "addPoliciesEx",
  "removePolicies",
  "removeFilteredPolicy",
  "updatePolicy",
  "getPolicy",
];

interface PolicyModel {
  addPolicy(sec: string, ptype: string, rule: string[]): unknown;
}

interface Lib {
  newModelFromString(text: string): unknown;
  newEnforcer(model: unknown, adapter: unknown): Promise<Enforcer>;
}

interface Enforcer {
  setWatcher(watcher: DownWatcher): unknown;
  setWatcherEx(watcher: DownWatcher): unknown;
  addPolicy(...rule: string[]): Promise<boolean>;
  addPolicies(rules: string[][]): Promise<boolean>;
  addPoliciesEx(rules: string[][]): Promise<boolean>;
  removePolicies(rules: string[][]): Promise<boolean>;
  removeFilteredPolicy(index: number, ...values: string[]): Promise<boolean>;
  updatePolicy(oldRule: string[], newRule: string[]): Promise<boolean>;
  getPolicy(): Promise<string[][]>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLib(value: unknown): value is Lib {
  return (
    isRecord(value) &&
    typeof value.newModelFromString === "function" &&
    typeof value.newEnforcer === "function"
  );
}

function isEnforcer(value: unknown): value is Enforcer {
  return isRecord(value) && ENFORCER_METHODS.every((name) => typeof value[name] === "function");
}

function loadLib(src: string): Lib {
  const require = createRequire(import.meta.url);
  const loaded: unknown = require(join(src, "index.js"));
  if (!isLib(loaded)) throw new Error(`${src} does not export newEnforcer and newModelFromString`);
  return loaded;
}

// Every method except setUpdateCallback fails asynchronously, like a watcher that is down.
class DownWatcher {
  setUpdateCallback(_callback: () => void): void {}
  async update(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForAddPolicy(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForRemovePolicy(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForRemoveFilteredPolicy(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForSavePolicy(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForAddPolicies(): Promise<void> {
    throw new Error(DOWN);
  }
  async updateForRemovePolicies(): Promise<void> {
    throw new Error(DOWN);
  }
}

function sameRule(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((field, i) => field === b[i]);
}

class MemoryAdapter {
  rules: string[][] = [["alice", "data1", "read"]];

  async loadPolicy(model: PolicyModel): Promise<void> {
    for (const rule of this.rules) model.addPolicy("p", "p", rule);
  }
  async savePolicy(): Promise<boolean> {
    return true;
  }
  async addPolicy(_sec: string, _ptype: string, rule: string[]): Promise<void> {
    this.rules.push(rule);
  }
  async addPolicies(_sec: string, _ptype: string, rules: string[][]): Promise<void> {
    this.rules.push(...rules);
  }
  async removePolicy(_sec: string, _ptype: string, rule: string[]): Promise<void> {
    this.rules = this.rules.filter((item) => !sameRule(item, rule));
  }
  async removePolicies(_sec: string, _ptype: string, rules: string[][]): Promise<void> {
    this.rules = this.rules.filter((item) => !rules.some((rule) => sameRule(item, rule)));
  }
  async removeFilteredPolicy(
    _sec: string,
    _ptype: string,
    fieldIndex: number,
    ...values: string[]
  ): Promise<void> {
    this.rules = this.rules.filter(
      (item) => !values.every((value, i) => item[fieldIndex + i] === value),
    );
  }
  async updatePolicy(
    _sec: string,
    _ptype: string,
    oldRule: string[],
    newRule: string[],
  ): Promise<void> {
    this.rules = this.rules.map((item) => (sameRule(item, oldRule) ? newRule : item));
  }
}

type Call = (enforcer: Enforcer) => Promise<boolean>;

const CALLS: Record<string, Call> = {
  addPolicy: (e) => e.addPolicy("bob", "data2", "write"),
  addPolicies: (e) => e.addPolicies([["bob", "data2", "write"]]),
  addPoliciesEx: (e) => e.addPoliciesEx([["bob", "data2", "write"]]),
  removePolicies: (e) => e.removePolicies([["alice", "data1", "read"]]),
  removeFilteredPolicy: (e) => e.removeFilteredPolicy(0, "alice"),
  updatePolicy: (e) =>
    e.updatePolicy(["alice", "data1", "read"], ["alice", "data1", "write"]),
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function callOnce(enforcer: Enforcer, method: string): Promise<unknown> {
  const call = CALLS[method];
  if (!call) throw new Error(`unknown method ${method}`);
  try {
    return { call: "returned", value: await call(enforcer) };
  } catch (error) {
    return { call: "caught", message: errorMessage(error) };
  }
}

async function main(): Promise<void> {
  const [src = "", method = "", kind = ""] = process.argv.slice(2);
  const lib = loadLib(src);
  const adapter = new MemoryAdapter();
  const enforcer = await lib.newEnforcer(lib.newModelFromString(MODEL_TEXT), adapter);
  if (!isEnforcer(enforcer)) throw new Error("the enforcer lacks the expected methods");
  const watcher = new DownWatcher();
  if (kind === "watcherEx") await enforcer.setWatcherEx(watcher);
  else await enforcer.setWatcher(watcher);

  console.log(JSON.stringify(await callOnce(enforcer, method)));
  await new Promise((resolve) => setTimeout(resolve, 50));
  console.log(
    JSON.stringify({ alive: true, saved: adapter.rules, memory: await enforcer.getPolicy() }),
  );
}

await main();
