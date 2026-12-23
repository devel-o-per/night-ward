import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export type Side = "old" | "new";

interface Folder {
  commit: string;
  files: Record<string, string>;
}

interface Fix extends Folder {
  base: string;
}

interface Manifest {
  common: Record<string, string>;
  bases: Record<string, Folder>;
  fixes: Record<string, Fix>;
}

interface Source {
  rel: string;
  dir: string;
  id: string;
}

const SNAPSHOT = fileURLToPath(new URL("../../proof/node-casbin/", import.meta.url));
const REPO_NODE_MODULES = fileURLToPath(new URL("../../node_modules", import.meta.url));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "string");
}

function isFolder(value: unknown): value is Folder {
  return isRecord(value) && typeof value.commit === "string" && isStringMap(value.files);
}

function isFix(value: unknown): value is Fix {
  return isFolder(value) && isRecord(value) && typeof value.base === "string";
}

function isManifest(value: unknown): value is Manifest {
  return (
    isRecord(value) &&
    isStringMap(value.common) &&
    isRecord(value.bases) &&
    Object.values(value.bases).every(isFolder) &&
    isRecord(value.fixes) &&
    Object.values(value.fixes).every(isFix)
  );
}

function readManifest(snapshot: string): Manifest {
  const raw: unknown = JSON.parse(readFileSync(join(snapshot, "manifest.json"), "utf8"));
  if (!isManifest(raw)) throw new Error("manifest.json does not have the expected shape");
  return raw;
}

function readHashes(snapshot: string): Record<string, string> {
  const raw: unknown = JSON.parse(readFileSync(join(snapshot, "sha256.json"), "utf8"));
  if (!isStringMap(raw)) throw new Error("sha256.json does not have the expected shape");
  return raw;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sourcesFor(manifest: Manifest, pr: number, side: Side): Source[] {
  const fix = manifest.fixes[String(pr)];
  if (!fix) throw new Error(`PR ${pr} is not in the manifest`);
  const base = manifest.bases[fix.base];
  if (!base) throw new Error(`base ${fix.base} of PR ${pr} is not in the manifest`);
  const parts: Array<[string, Record<string, string>]> = [
    ["common", manifest.common],
    [`bases/${fix.base}`, base.files],
  ];
  if (side === "new") parts.push([`fixes/${pr}`, fix.files]);
  return parts.flatMap(([dir, files]) =>
    Object.entries(files).map(([rel, id]) => ({ rel, dir, id })),
  );
}

function verifySources(snapshot: string, sources: Source[]): Array<Source & { bytes: Buffer }> {
  const hashes = readHashes(snapshot);
  return sources.map((source) => {
    const bytes = readFileSync(join(snapshot, source.dir, source.rel));
    if (hashes[`${source.dir}/${source.rel}`] !== sha256(bytes)) {
      throw new Error(`${source.rel} is not the file from git`);
    }
    return { ...source, bytes };
  });
}

const converted = new Map<string, string>();

function toCommonJs(id: string, text: string): string {
  const cached = converted.get(id);
  if (cached !== undefined) return cached;
  const output = ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  converted.set(id, output);
  return output;
}

// Lets `require("minimatch")` in the converted code find this repository's packages.
function prepareRoot(outRoot: string): void {
  mkdirSync(outRoot, { recursive: true });
  writeFileSync(join(outRoot, "package.json"), '{"type":"commonjs"}\n');
  const link = join(outRoot, "node_modules");
  rmSync(link, { force: true });
  symlinkSync(REPO_NODE_MODULES, link, "dir");
}

function writeSources(treeRoot: string, sources: Array<Source & { bytes: Buffer }>): void {
  for (const source of sources) {
    if (source.rel.endsWith(".d.ts")) continue;
    const target = join(treeRoot, source.rel.replace(/\.ts$/, ".js"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, toCommonJs(source.id, source.bytes.toString("utf8")));
  }
}

export function buildTree(
  pr: number,
  side: Side,
  outRoot: string,
  snapshot: string = SNAPSHOT,
): string {
  const manifest = readManifest(snapshot);
  const sources = verifySources(snapshot, sourcesFor(manifest, pr, side));
  prepareRoot(outRoot);
  const treeRoot = join(outRoot, `${pr}-${side}`);
  writeSources(treeRoot, sources);
  return join(treeRoot, "src");
}
