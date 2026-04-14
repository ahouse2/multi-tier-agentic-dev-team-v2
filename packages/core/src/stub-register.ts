import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import type { StubFinding, StubRegistration, StubValidationResult } from "./contracts";

const FLAGGED_TERMS = ["TODO", "FIXME", "STUB", "mock", "placeholder", "simulate", "fake"];
const EXCLUDED_DIRECTORIES = new Set([
  ".agentic",
  ".git",
  ".venv",
  "__pycache__",
  "coverage",
  "dist",
  "node_modules",
  "vendor"
]);
const EXCLUDED_FILES = new Set([
  "docs/stub-register.md",
  "packages/core/src/stub-register.ts"
]);
const EXCLUDED_EXTENSIONS = new Set([".md", ".pyc"]);

function parseStubRegister(contents: string): StubRegistration[] {
  return contents
    .split("\n")
    .slice(4)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|") && !line.includes("---"))
    .map((line) => line.split("|").map((segment) => segment.trim()))
    .filter((segments) => segments.length >= 10 && segments[1] && segments[1] !== "Path")
    .map((segments) => ({
      path: segments[1],
      symbolOrCapability: segments[2],
      type: segments[3],
      runtimeImpact: segments[4],
      blockerStatus: segments[5],
      owner: segments[6],
      exitCriteria: segments[7],
      introducedBy: segments[8]
    }));
}

function matchesFlaggedTerm(line: string, term: string): boolean {
  if (term === "TODO" || term === "FIXME" || term === "STUB") {
    return new RegExp(`\\b${term}\\b`).test(line);
  }

  return new RegExp(`\\b${term}\\b`, "i").test(line);
}

async function walk(rootDir: string, directory: string, collector: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const absolutePath = join(directory, entry.name);
    const relativePath = relative(rootDir, absolutePath);

    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRECTORIES.has(entry.name)) {
        await walk(rootDir, absolutePath, collector);
      }
      continue;
    }

    if (entry.isFile()) {
      if (entry.name.startsWith("._")) {
        continue;
      }
      collector.push(relativePath);
    }
  }
}

function findFlaggedTerms(path: string, contents: string): StubFinding[] {
  const lines = contents.split("\n");
  const findings: StubFinding[] = [];

  lines.forEach((line, index) => {
    for (const term of FLAGGED_TERMS) {
      if (matchesFlaggedTerm(line, term)) {
        findings.push({
          path,
          line: index + 1,
          term,
          content: line.trim()
        });
      }
    }
  });

  return findings;
}

export async function validateStubUsage(rootDir: string): Promise<StubValidationResult> {
  const registerPath = join(rootDir, "docs", "stub-register.md");
  const registerContents = await readFile(registerPath, "utf8");
  const registered = parseStubRegister(registerContents);
  const trackedPaths = new Set(registered.map((item) => item.path));
  const files: string[] = [];
  await walk(rootDir, rootDir, files);

  const unregistered: StubFinding[] = [];

  for (const path of files) {
    if (EXCLUDED_FILES.has(path)) {
      continue;
    }
    if (path.startsWith("docs/")) {
      continue;
    }
    if (path.includes("/tests/") || path.endsWith(".test.ts") || path.endsWith(".test.py")) {
      continue;
    }
    if (Array.from(EXCLUDED_EXTENSIONS).some((extension) => path.endsWith(extension))) {
      continue;
    }

    const absolutePath = join(rootDir, path);
    const fileInfo = await stat(absolutePath).catch(() => null);
    if (!fileInfo) {
      continue;
    }
    if (!fileInfo.isFile()) {
      continue;
    }

    const contents = await readFile(absolutePath, "utf8").catch(() => "");
    if (!contents) {
      continue;
    }

    const findings = findFlaggedTerms(path, contents);
    for (const finding of findings) {
      if (!trackedPaths.has(path)) {
        unregistered.push(finding);
      }
    }
  }

  return {
    ok: unregistered.length === 0,
    registered,
    unregistered
  };
}
