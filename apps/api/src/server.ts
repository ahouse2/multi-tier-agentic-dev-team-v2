import type { OrgConfig } from "../../../packages/core/src/contracts";
import { RuntimeStore } from "../../../packages/core/src/db";

interface CreateApiHandlerInput {
  store: RuntimeStore;
  org: OrgConfig;
}

export function createApiHandler(input: CreateApiHandlerInput) {
  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ status: "ready" });
    }

    if (url.pathname === "/api/org") {
      return json(input.org);
    }

    if (url.pathname === "/api/runs") {
      const runs = input.store.listRuns().map((run) => ({
        ...run,
        title: input.store.getTask(run.taskId)?.title ?? "Unknown task"
      }));
      return json({ runs });
    }

    const runMatch = url.pathname.match(/^\/api\/runs\/([^/]+)$/);
    if (runMatch) {
      const runId = runMatch[1] ?? "";
      const run = input.store.getRun(runId);
      if (!run) {
        return json({ error: "Run not found" }, { status: 404 });
      }

      const task = input.store.getTask(run.taskId);
      const assignments = input.store.listAssignments(runId);
      const threads = input.store.listThreads(runId);
      const messages = threads.flatMap((thread) => input.store.listThreadMessages(thread.id));
      const artifacts = input.store.listArtifacts(runId);
      const events = input.store.listEvents(runId);
      const approvals = input.store.listApprovals(runId);

      return json({
        run,
        task,
        assignments,
        threads,
        messages,
        artifacts,
        events,
        approvals
      });
    }

    return json({ error: "Not found" }, { status: 404 });
  };
}

function json(payload: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(payload), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(init?.headers ?? {})
    }
  });
}
