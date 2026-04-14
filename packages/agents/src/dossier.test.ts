import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compactMemory, loadDossier } from "./dossier";

describe("loadDossier", () => {
  test("parses markdown front matter and body into a dossier model", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-dossier-"));
    const dossierPath = join(root, "kepler.md");

    writeFileSync(
      dossierPath,
      [
        "---",
        "callsign: Kepler",
        "role: team-lead",
        "team: Architecture",
        "missionAuthority: Plan architecture work",
        "personalityTraits:",
        "  - exacting",
        "  - skeptical",
        "allowedTools:",
        "  - knowledge.search",
        "allowedSkills:",
        "  - delegate",
        "domainExpertise:",
        "  - architecture",
        "memorySnapshotReferences:",
        "  - medium:architecture-routing",
        "currentDirectives:",
        "  - Keep topology coherent",
        "---",
        "",
        "Kepler was trained to break sprawling systems into crisp boundaries.",
        ""
      ].join("\n"),
      "utf8"
    );

    const dossier = await loadDossier(dossierPath);

    expect(dossier.callsign).toBe("Kepler");
    expect(dossier.personalityTraits).toContain("skeptical");
    expect(dossier.body).toContain("crisp boundaries");
  });

  test("accepts snake_case front matter keys used by checked-in dossiers", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-dossier-snake-"));
    const dossierPath = join(root, "atlas.md");

    writeFileSync(
      dossierPath,
      [
        "---",
        "callsign: Atlas",
        "role: Orchestrator",
        "team: Orchestration",
        "mission_authority: Route work",
        "personality_traits:",
        "  - skeptical",
        "allowed_tools:",
        "  - knowledge.search",
        "allowed_skills:",
        "  - delegate",
        "domain_expertise:",
        "  - orchestration",
        "memory_snapshot_references:",
        "  - docs/decisions/example.md",
        "current_directives:",
        "  - Keep runs coherent",
        "---",
        "",
        "Atlas coordinates the roster.",
        ""
      ].join("\n"),
      "utf8"
    );

    const dossier = await loadDossier(dossierPath);

    expect(dossier.missionAuthority).toBe("Route work");
    expect(dossier.allowedTools).toEqual(["knowledge.search"]);
    expect(dossier.currentDirectives).toEqual(["Keep runs coherent"]);
  });
});

describe("compactMemory", () => {
  test("rolls short-term memories into medium-term summaries when threshold is exceeded", () => {
    const result = compactMemory({
      shortTerm: [
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine"
      ],
      mediumTerm: [],
      longTerm: []
    });

    expect(result.shortTerm).toEqual(["six", "seven", "eight", "nine"]);
    expect(result.mediumTerm).toHaveLength(1);
    expect(result.mediumTerm[0]).toContain("one");
    expect(result.longTerm).toHaveLength(0);
  });
});
