import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { validateWorkspace } from "./validate";

describe("validateWorkspace", () => {
  test("surfaces unregistered stub markers", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-validate-"));
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(
      join(root, "docs", "stub-register.md"),
      "# Stub Register\n\n| Path | Symbol/Capability | Type | Runtime Impact | Blocker Status | Owner | Exit Criteria | Introduced By |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n"
    );
    writeFileSync(join(root, "src", "bad.ts"), "export const value = 'placeholder';\n");

    const result = await validateWorkspace(root);

    expect(result.ok).toBe(false);
    expect(result.unregistered[0]?.path).toBe("src/bad.ts");
  });
});
