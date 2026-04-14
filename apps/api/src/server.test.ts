import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RuntimeStore } from "../../../packages/core/src/db";
import type { OrgConfig } from "../../../packages/core/src/contracts";
import { createApiHandler } from "./server";

describe("createApiHandler", () => {
  test("serves health, org topology, and run detail from the runtime store", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-api-"));
    const store = new RuntimeStore(join(root, "runtime.sqlite"));
    store.initialize();

    const taskId = store.createTask({
      role: "planner",
      title: "Inspect platform",
      targetRepo: "/tmp/repo",
      prompt: "Inspect the current state."
    });
    const runId = store.createRun(taskId, "review");
    const assignmentId = store.createAssignment({
      runId,
      teamName: "Architecture",
      agentCallsign: "Kepler",
      role: "lead",
      title: "Review architecture"
    });
    const threadId = store.createThread(runId, "architecture", "Architecture thread");
    store.appendThreadMessage({
      threadId,
      assignmentId,
      authorCallsign: "Kepler",
      kind: "status",
      body: "Review started."
    });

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
          specialists: []
        }
      ]
    };

    const handler = createApiHandler({ store, org });

    const healthResponse = await handler(new Request("http://localhost/health"));
    const orgResponse = await handler(new Request("http://localhost/api/org"));
    const runsResponse = await handler(new Request("http://localhost/api/runs"));
    const runResponse = await handler(new Request(`http://localhost/api/runs/${runId}`));

    expect(healthResponse.status).toBe(200);
    expect(await healthResponse.json()).toEqual({ status: "ready" });
    expect((await orgResponse.json()).orchestrator.callsign).toBe("Atlas");
    expect((await runsResponse.json()).runs).toHaveLength(1);

    const runPayload = await runResponse.json();
    expect(runPayload.run.id).toBe(runId);
    expect(runPayload.assignments).toHaveLength(1);
    expect(runPayload.threads).toHaveLength(1);
    expect(runPayload.messages).toHaveLength(1);
  });
});
