import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RuntimeStore } from "./db";

describe("RuntimeStore", () => {
  test("creates schema and persists tasks, runs, and events", () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-db-"));
    const store = new RuntimeStore(join(root, "runtime.sqlite"));

    store.initialize();
    const taskId = store.createTask({
      role: "planner",
      title: "Inspect repo",
      targetRepo: "/tmp/repo",
      prompt: "Review the workspace"
    });
    const runId = store.createRun(taskId, "review");
    store.appendEvent(runId, "planner.started", { ok: true });

    const task = store.getTask(taskId);
    const run = store.getRun(runId);
    const events = store.listEvents(runId);

    expect(task?.title).toBe("Inspect repo");
    expect(run?.mode).toBe("review");
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe("planner.started");
  });

  test("persists assignments, threads, tool invocations, and agent memory for multi-team runs", () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-db-"));
    const store = new RuntimeStore(join(root, "runtime.sqlite"));

    store.initialize();
    const taskId = store.createTask({
      role: "planner",
      title: "Coordinate teams",
      targetRepo: "/tmp/repo",
      prompt: "Deliver a tested change"
    });
    const runId = store.createRun(taskId, "execute");
    const assignmentId = store.createAssignment({
      runId,
      teamName: "Architecture",
      agentCallsign: "Kepler",
      role: "lead",
      title: "Break the request into specialist work"
    });
    const threadId = store.createThread(runId, "architecture", "Architecture planning thread");

    store.appendThreadMessage({
      threadId,
      assignmentId,
      authorCallsign: "Kepler",
      kind: "status",
      body: "Routing analysis to Lattice and Vector."
    });
    store.recordToolInvocation({
      runId,
      assignmentId,
      toolId: "knowledge.search",
      status: "completed",
      inputSummary: "search engineering decisions",
      outputSummary: "2 decision notes matched"
    });
    store.appendMemory({
      agentCallsign: "Kepler",
      tier: "short",
      runId,
      content: "Prefers to route architecture review through Lattice before Vector."
    });

    const assignments = store.listAssignments(runId);
    const threads = store.listThreads(runId);
    const messages = store.listThreadMessages(threadId);
    const toolInvocations = store.listToolInvocations(runId);
    const memories = store.listMemory("Kepler");

    expect(assignments).toHaveLength(1);
    expect(assignments[0]?.teamName).toBe("Architecture");
    expect(threads).toHaveLength(1);
    expect(threads[0]?.channel).toBe("architecture");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.authorCallsign).toBe("Kepler");
    expect(toolInvocations).toHaveLength(1);
    expect(toolInvocations[0]?.toolId).toBe("knowledge.search");
    expect(memories).toHaveLength(1);
    expect(memories[0]?.tier).toBe("short");
  });
});
