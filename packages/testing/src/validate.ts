import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { validateStubUsage } from "../../core/src/stub-register";

export interface WorkspaceValidationResult {
  ok: boolean;
  registered: Awaited<ReturnType<typeof validateStubUsage>>["registered"];
  unregistered: Awaited<ReturnType<typeof validateStubUsage>>["unregistered"];
  runSummaryIssues: string[];
}

export async function validateWorkspace(rootDir: string): Promise<WorkspaceValidationResult> {
  const stubValidation = await validateStubUsage(rootDir);
  const runSummaryIssues: string[] = [];
  const runsDir = join(rootDir, "docs", "runs");

  try {
    const files = await readdir(runsDir, { withFileTypes: true });
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) {
        continue;
      }

      const contents = await readFile(join(runsDir, entry.name), "utf8");
      if (!contents.includes("docs/stub-register.md")) {
        runSummaryIssues.push(`docs/runs/${entry.name}`);
      }
    }
  } catch {
    // The runs directory is optional until the first orchestrated run.
  }

  return {
    ok: stubValidation.ok && runSummaryIssues.length === 0,
    registered: stubValidation.registered,
    unregistered: stubValidation.unregistered,
    runSummaryIssues
  };
}
