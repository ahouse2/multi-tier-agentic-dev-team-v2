import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RuntimeStore } from "../../core/src/db";
import type { OrgConfig } from "../../core/src/contracts";
import { OrchestratorEngine } from "./bootstrap";

describe("OrchestratorEngine", () => {
  test("materializes team threads and lead/specialist assignments for a run", () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-orchestrator-"));
    const store = new RuntimeStore(join(root, "runtime.sqlite"));
    store.initialize();

    const taskId = store.createTask({
      role: "planner",
      title: "Improve the platform",
      targetRepo: "/tmp/repo",
      prompt: "Plan and deliver a real improvement."
    });
    const runId = store.createRun(taskId, "execute");
    const org: OrgConfig = {
      dossierRoot: join(root, "org", "teams"),
      orchestrator: {
        callsign: "Atlas",
        dossier: join(root, "org", "teams", "orchestrator", "atlas.md")
      },
      teams: [
        {
          name: "Architecture",
          lead: {
            callsign: "Kepler",
            dossier: join(root, "org", "teams", "architecture", "lead.md")
          },
          specialists: [
            {
              callsign: "Lattice",
              dossier: join(root, "org", "teams", "architecture", "specialists", "lattice.md")
            }
          ]
        },
        {
          name: "Verification",
          lead: {
            callsign: "Sentinel",
            dossier: join(root, "org", "teams", "verification", "lead.md")
          },
          specialists: [
            {
              callsign: "Probe",
              dossier: join(root, "org", "teams", "verification", "specialists", "probe.md")
            }
          ]
        }
      ]
    };

    const engine = new OrchestratorEngine(store, org);
    const topology = engine.bootstrapRun(runId, "Improve the platform", "Plan and deliver a real improvement.");

    const assignments = store.listAssignments(runId);
    const threads = store.listThreads(runId);
    const orchestratorThread = threads.find((thread) => thread.channel === "orchestrator");
    const orchestratorMessages = orchestratorThread ? store.listThreadMessages(orchestratorThread.id) : [];

    expect(topology.assignmentsCreated).toBe(4);
    expect(topology.threadsCreated).toBe(3);
    expect(assignments.map((assignment) => assignment.agentCallsign)).toEqual([
      "Kepler",
      "Lattice",
      "Sentinel",
      "Probe"
    ]);
    expect(orchestratorMessages[0]?.body).toContain("Atlas delegated");
  });
});
