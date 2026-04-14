import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { KnowledgeVault } from "./vault";

describe("KnowledgeVault", () => {
  test("writes notes into engineering-stack knowledge paths, links artifacts, and ignores AppleDouble files in search", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-knowledge-"));
    const vault = new KnowledgeVault(root);

    const briefPath = await vault.writeNote({
      kind: "brief",
      slug: "architecture-routing",
      title: "Architecture Routing",
      body: "Route analysis to Kepler before handing implementation to Forge.",
      tags: ["architecture", "routing"]
    });

    await vault.linkArtifact(briefPath, "/tmp/artifacts/plan.md", "plan artifact");
    writeFileSync(join(root, "engineering-stack", "notes", "._ignore-me.md"), "Route analysis to nobody.", "utf8");

    const brief = await vault.readNote(briefPath);
    const search = await vault.search("Kepler");

    expect(briefPath.endsWith("/engineering-stack/briefs/architecture-routing.md")).toBe(true);
    expect(brief).toContain("# Architecture Routing");
    expect(brief).toContain("plan artifact");
    expect(search.hits).toHaveLength(1);
    expect(search.hits[0]?.path).toBe("engineering-stack/briefs/architecture-routing.md");
  });
});
