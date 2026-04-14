import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { validateStubUsage } from "./stub-register";

describe("validateStubUsage", () => {
  test("fails when flagged terms are present without registration", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-stubs-"));
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "src", "example.ts"), "export const note = 'TODO: wire real provider';\n");
    writeFileSync(
      join(root, "docs", "stub-register.md"),
      "# Stub Register\n\n| Path | Symbol/Capability | Type | Runtime Impact | Blocker Status | Owner | Exit Criteria | Introduced By |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n"
    );

    const result = await validateStubUsage(root);

    expect(result.ok).toBe(false);
    expect(result.unregistered).toHaveLength(1);
    expect(result.unregistered[0]?.path.endsWith("src/example.ts")).toBe(true);
  });

  test("ignores AppleDouble metadata files during validation", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-stubs-"));
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "src", "example.ts"), "export const note = 'ready';\n");
    writeFileSync(join(root, "src", "._example.ts"), "TODO metadata");
    writeFileSync(
      join(root, "docs", "stub-register.md"),
      "# Stub Register\n\n| Path | Symbol/Capability | Type | Runtime Impact | Blocker Status | Owner | Exit Criteria | Introduced By |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n"
    );

    const result = await validateStubUsage(root);

    expect(result.ok).toBe(true);
    expect(result.unregistered).toHaveLength(0);
  });
});
