import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type KnowledgeNoteKind = "run" | "decision" | "brief" | "note";

export interface KnowledgeNoteInput {
  kind: KnowledgeNoteKind;
  slug: string;
  title: string;
  body: string;
  tags?: string[];
}

export interface RunSummaryInput {
  runId: string;
  title: string;
  summary: string;
  stubRegisterPath: string;
}

export interface SearchHit {
  path: string;
  line: number;
  column: number;
  snippet: string;
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
}

export class KnowledgeVault {
  readonly root: string;
  readonly baseDir: string;
  readonly runsDir: string;
  readonly decisionsDir: string;
  readonly briefsDir: string;
  readonly notesDir: string;

  public constructor(root: string) {
    this.root = resolve(root);
    this.baseDir = join(this.root, "engineering-stack");
    this.runsDir = join(this.baseDir, "runs");
    this.decisionsDir = join(this.baseDir, "decisions");
    this.briefsDir = join(this.baseDir, "briefs");
    this.notesDir = join(this.baseDir, "notes");
  }

  public async ensureReady(): Promise<void> {
    await mkdir(this.runsDir, { recursive: true });
    await mkdir(this.decisionsDir, { recursive: true });
    await mkdir(this.briefsDir, { recursive: true });
    await mkdir(this.notesDir, { recursive: true });
  }

  public async writeNote(input: KnowledgeNoteInput): Promise<string> {
    await this.ensureReady();
    const filePath = join(this.directoryFor(input.kind), `${sanitize(input.slug)}.md`);
    const tags = input.tags ?? [];
    const frontMatter = tags.length > 0
      ? ["---", "tags:", ...tags.map((tag) => `  - ${tag}`), "---", ""].join("\n")
      : "";
    const contents = [
      frontMatter,
      `# ${input.title.trim()}`,
      "",
      input.body.trim(),
      ""
    ]
      .filter((part, index, parts) => !(part === "" && parts[index - 1] === ""))
      .join("\n");

    await writeFile(filePath, contents, "utf8");
    return filePath;
  }

  public async readNote(notePath: string): Promise<string> {
    const resolvedPath = isAbsolute(notePath) ? notePath : resolve(this.root, notePath);
    return readFile(resolvedPath, "utf8");
  }

  public async appendRunSummary(input: RunSummaryInput): Promise<string> {
    const filePath = await this.writeNote({
      kind: "run",
      slug: input.runId,
      title: input.title,
      body: [
        `- Run ID: \`${input.runId}\``,
        `- Summary: ${input.summary.trim()}`,
        `- Stub register: [${input.stubRegisterPath}](${input.stubRegisterPath})`
      ].join("\n")
    });

    return filePath;
  }

  public async linkArtifact(notePath: string, artifactPath: string, label: string): Promise<void> {
    const resolvedNotePath = isAbsolute(notePath) ? notePath : resolve(this.root, notePath);
    const contents = await readFile(resolvedNotePath, "utf8");
    const relativeArtifactPath = relative(dirname(resolvedNotePath), artifactPath).replaceAll("\\", "/");
    const line = `- Artifact: [${label}](${relativeArtifactPath})`;
    const nextContents = contents.endsWith("\n")
      ? `${contents}${line}\n`
      : `${contents}\n${line}\n`;
    await writeFile(resolvedNotePath, nextContents, "utf8");
  }

  public async search(query: string): Promise<SearchResult> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { query, hits: [] };
    }

    const hits = await this.searchWithRipgrep(trimmed).catch(async () => this.searchWithFilesystem(trimmed));
    hits.sort((left, right) => {
      const pathCompare = left.path.localeCompare(right.path);
      if (pathCompare !== 0) {
        return pathCompare;
      }
      const lineCompare = left.line - right.line;
      if (lineCompare !== 0) {
        return lineCompare;
      }
      return left.column - right.column;
    });

    return { query, hits };
  }

  private directoryFor(kind: KnowledgeNoteKind): string {
    switch (kind) {
      case "run":
        return this.runsDir;
      case "decision":
        return this.decisionsDir;
      case "brief":
        return this.briefsDir;
      case "note":
        return this.notesDir;
      default:
        return this.notesDir;
    }
  }

  private async searchWithRipgrep(query: string): Promise<SearchHit[]> {
    const { stdout } = await execFileAsync("rg", [
      "--line-number",
      "--column",
      "--hidden",
      "--glob",
      "!.git",
      "--glob",
      "!node_modules",
      "--glob",
      "!**/._*",
      query,
      this.root
    ], { maxBuffer: 10 * 1024 * 1024 });

    return stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => parseRgLine(this.root, line))
      .filter((hit) => !shouldSkip(hit.path));
  }

  private async searchWithFilesystem(query: string): Promise<SearchHit[]> {
    const hits: SearchHit[] = [];
    const pattern = new RegExp(escapeRegExp(query), "i");
    const queue = [this.root];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) {
        continue;
      }

      for (const entry of await readdir(current, { withFileTypes: true })) {
        if (shouldSkip(entry.name)) {
          continue;
        }

        const fullPath = join(current, entry.name);
        if (entry.isDirectory()) {
          queue.push(fullPath);
          continue;
        }

        if (!entry.isFile()) {
          continue;
        }

        const content = await readFile(fullPath, "utf8").catch(() => null);
        if (content === null) {
          continue;
        }

        const lines = content.split(/\r?\n/);
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index];
          const column = line.search(pattern);
          if (column === -1) {
            continue;
          }

          hits.push({
            path: relative(this.root, fullPath).replaceAll("\\", "/"),
            line: index + 1,
            column: column + 1,
            snippet: line.trim()
          });
        }
      }
    }

    return hits;
  }
}

function sanitize(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function parseRgLine(root: string, line: string): SearchHit {
  const match = line.match(/^(.+?):(\d+):(\d+):(.*)$/);
  if (!match) {
    throw new Error(`Unable to parse rg output: ${line}`);
  }

  return {
    path: relative(root, match[1]).replaceAll("\\", "/"),
    line: Number(match[2]),
    column: Number(match[3]),
    snippet: match[4].trim()
  };
}

function shouldSkip(name: string): boolean {
  return name === ".git" || name === "node_modules" || name.startsWith("._");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
