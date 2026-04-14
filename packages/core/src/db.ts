import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AgentMemoryRecord,
  AgentRole,
  ArtifactRecord,
  ApprovalRecord,
  AssignmentRecord,
  AssignmentStatus,
  EventRecord,
  MemoryTier,
  RunMode,
  RunRecord,
  TaskRecord,
  ThreadMessageRecord,
  ThreadRecord,
  ToolInvocationRecord
} from "./contracts";

interface CreateTaskInput {
  role: AgentRole;
  title: string;
  targetRepo: string;
  prompt: string;
  metadata?: Record<string, unknown>;
}

interface CreateAssignmentInput {
  runId: string;
  teamName: string;
  agentCallsign: string;
  role: string;
  title: string;
  status?: AssignmentStatus;
  parentAssignmentId?: string | null;
}

interface AppendThreadMessageInput {
  threadId: string;
  assignmentId?: string | null;
  authorCallsign: string;
  kind: string;
  body: string;
}

interface RecordToolInvocationInput {
  runId: string;
  assignmentId?: string | null;
  toolId: string;
  status: string;
  inputSummary: string;
  outputSummary?: string | null;
}

interface AppendMemoryInput {
  agentCallsign: string;
  tier: MemoryTier;
  runId?: string | null;
  content: string;
}

export class RuntimeStore {
  private readonly database: Database;

  public constructor(databasePath: string) {
    mkdirSync(dirname(databasePath), { recursive: true });
    this.database = new Database(databasePath);
  }

  public initialize(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        title TEXT NOT NULL,
        target_repo TEXT NOT NULL,
        prompt TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        FOREIGN KEY(task_id) REFERENCES tasks(id)
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        path TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        action TEXT NOT NULL,
        approved INTEGER NOT NULL,
        actor TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS assignments (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        team_name TEXT NOT NULL,
        agent_callsign TEXT NOT NULL,
        role TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        parent_assignment_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id),
        FOREIGN KEY(parent_assignment_id) REFERENCES assignments(id)
      );
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        topic TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS thread_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        assignment_id TEXT,
        author_callsign TEXT NOT NULL,
        kind TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(thread_id) REFERENCES threads(id),
        FOREIGN KEY(assignment_id) REFERENCES assignments(id)
      );
      CREATE TABLE IF NOT EXISTS tool_invocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        assignment_id TEXT,
        tool_id TEXT NOT NULL,
        status TEXT NOT NULL,
        input_summary TEXT NOT NULL,
        output_summary TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id),
        FOREIGN KEY(assignment_id) REFERENCES assignments(id)
      );
      CREATE TABLE IF NOT EXISTS agent_memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        agent_callsign TEXT NOT NULL,
        tier TEXT NOT NULL,
        run_id TEXT,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS stub_registry (
        path TEXT NOT NULL,
        symbol_or_capability TEXT NOT NULL,
        stub_type TEXT NOT NULL,
        runtime_impact TEXT NOT NULL,
        blocker_status TEXT NOT NULL,
        owner TEXT NOT NULL,
        exit_criteria TEXT NOT NULL,
        introduced_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  public createTask(input: CreateTaskInput): string {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.database
      .query(
        "INSERT INTO tasks (id, role, title, target_repo, prompt, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        id,
        input.role,
        input.title,
        input.targetRepo,
        input.prompt,
        JSON.stringify(input.metadata ?? {}),
        createdAt
      );

    return id;
  }

  public getTask(id: string): TaskRecord | null {
    const row = this.database
      .query(
        "SELECT id, role, title, target_repo, prompt, metadata, created_at FROM tasks WHERE id = ? LIMIT 1"
      )
      .get(id) as
      | {
          id: string;
          role: AgentRole;
          title: string;
          target_repo: string;
          prompt: string;
          metadata: string;
          created_at: string;
        }
      | null;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      role: row.role,
      title: row.title,
      targetRepo: row.target_repo,
      prompt: row.prompt,
      metadata: JSON.parse(row.metadata),
      createdAt: row.created_at
    };
  }

  public createRun(taskId: string, mode: RunMode): string {
    const id = randomUUID();
    const startedAt = new Date().toISOString();
    this.database
      .query(
        "INSERT INTO runs (id, task_id, mode, status, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(id, taskId, mode, "running", startedAt, null);

    return id;
  }

  public finishRun(runId: string, status: RunRecord["status"]): void {
    this.database
      .query("UPDATE runs SET status = ?, finished_at = ? WHERE id = ?")
      .run(status, new Date().toISOString(), runId);
  }

  public getRun(id: string): RunRecord | null {
    const row = this.database
      .query("SELECT id, task_id, mode, status, started_at, finished_at FROM runs WHERE id = ? LIMIT 1")
      .get(id) as
      | {
          id: string;
          task_id: string;
          mode: RunMode;
          status: RunRecord["status"];
          started_at: string;
          finished_at: string | null;
        }
      | null;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      taskId: row.task_id,
      mode: row.mode,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at
    };
  }

  public listRuns(limit = 20): RunRecord[] {
    const rows = this.database
      .query(
        "SELECT id, task_id, mode, status, started_at, finished_at FROM runs ORDER BY started_at DESC LIMIT ?"
      )
      .all(limit) as Array<{
      id: string;
      task_id: string;
      mode: RunMode;
      status: RunRecord["status"];
      started_at: string;
      finished_at: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      mode: row.mode,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at
    }));
  }

  public appendEvent(runId: string, eventType: string, payload: unknown): number {
    const result = this.database
      .query("INSERT INTO events (run_id, event_type, payload, created_at) VALUES (?, ?, ?, ?)")
      .run(runId, eventType, JSON.stringify(payload), new Date().toISOString());

    return Number(result.lastInsertRowid);
  }

  public listEvents(runId: string): EventRecord[] {
    const rows = this.database
      .query("SELECT id, run_id, event_type, payload, created_at FROM events WHERE run_id = ? ORDER BY id ASC")
      .all(runId) as Array<{
      id: number;
      run_id: string;
      event_type: string;
      payload: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      eventType: row.event_type,
      payload: row.payload,
      createdAt: row.created_at
    }));
  }

  public addArtifact(runId: string, kind: string, path: string, summary: string): number {
    const result = this.database
      .query("INSERT INTO artifacts (run_id, kind, path, summary, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(runId, kind, path, summary, new Date().toISOString());

    return Number(result.lastInsertRowid);
  }

  public listArtifacts(runId: string): ArtifactRecord[] {
    const rows = this.database
      .query("SELECT id, run_id, kind, path, summary, created_at FROM artifacts WHERE run_id = ? ORDER BY id ASC")
      .all(runId) as Array<{
      id: number;
      run_id: string;
      kind: string;
      path: string;
      summary: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      kind: row.kind,
      path: row.path,
      summary: row.summary,
      createdAt: row.created_at
    }));
  }

  public addApproval(runId: string, action: string, approved: boolean, actor: string): number {
    const result = this.database
      .query("INSERT INTO approvals (run_id, action, approved, actor, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(runId, action, approved ? 1 : 0, actor, new Date().toISOString());

    return Number(result.lastInsertRowid);
  }

  public listApprovals(runId: string): ApprovalRecord[] {
    const rows = this.database
      .query("SELECT id, run_id, action, approved, actor, created_at FROM approvals WHERE run_id = ? ORDER BY id ASC")
      .all(runId) as Array<{
      id: number;
      run_id: string;
      action: string;
      approved: number;
      actor: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      action: row.action,
      approved: row.approved === 1,
      actor: row.actor,
      createdAt: row.created_at
    }));
  }

  public createAssignment(input: CreateAssignmentInput): string {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const status = input.status ?? "pending";
    this.database
      .query(
        "INSERT INTO assignments (id, run_id, team_name, agent_callsign, role, title, status, parent_assignment_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        id,
        input.runId,
        input.teamName,
        input.agentCallsign,
        input.role,
        input.title,
        status,
        input.parentAssignmentId ?? null,
        createdAt,
        createdAt
      );

    return id;
  }

  public listAssignments(runId: string): AssignmentRecord[] {
    const rows = this.database
      .query(
        "SELECT id, run_id, team_name, agent_callsign, role, title, status, parent_assignment_id, created_at, updated_at FROM assignments WHERE run_id = ? ORDER BY created_at ASC"
      )
      .all(runId) as Array<{
      id: string;
      run_id: string;
      team_name: string;
      agent_callsign: string;
      role: string;
      title: string;
      status: AssignmentStatus;
      parent_assignment_id: string | null;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      teamName: row.team_name,
      agentCallsign: row.agent_callsign,
      role: row.role,
      title: row.title,
      status: row.status,
      parentAssignmentId: row.parent_assignment_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  public createThread(runId: string, channel: string, topic: string): string {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.database
      .query("INSERT INTO threads (id, run_id, channel, topic, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, runId, channel, topic, createdAt);

    return id;
  }

  public listThreads(runId: string): ThreadRecord[] {
    const rows = this.database
      .query("SELECT id, run_id, channel, topic, created_at FROM threads WHERE run_id = ? ORDER BY created_at ASC")
      .all(runId) as Array<{
      id: string;
      run_id: string;
      channel: string;
      topic: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      channel: row.channel,
      topic: row.topic,
      createdAt: row.created_at
    }));
  }

  public appendThreadMessage(input: AppendThreadMessageInput): string {
    const id = randomUUID();
    this.database
      .query(
        "INSERT INTO thread_messages (id, thread_id, assignment_id, author_callsign, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        id,
        input.threadId,
        input.assignmentId ?? null,
        input.authorCallsign,
        input.kind,
        input.body,
        new Date().toISOString()
      );

    return id;
  }

  public listThreadMessages(threadId: string): ThreadMessageRecord[] {
    const rows = this.database
      .query(
        "SELECT id, thread_id, assignment_id, author_callsign, kind, body, created_at FROM thread_messages WHERE thread_id = ? ORDER BY created_at ASC"
      )
      .all(threadId) as Array<{
      id: string;
      thread_id: string;
      assignment_id: string | null;
      author_callsign: string;
      kind: string;
      body: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      threadId: row.thread_id,
      assignmentId: row.assignment_id,
      authorCallsign: row.author_callsign,
      kind: row.kind,
      body: row.body,
      createdAt: row.created_at
    }));
  }

  public recordToolInvocation(input: RecordToolInvocationInput): number {
    const result = this.database
      .query(
        "INSERT INTO tool_invocations (run_id, assignment_id, tool_id, status, input_summary, output_summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        input.runId,
        input.assignmentId ?? null,
        input.toolId,
        input.status,
        input.inputSummary,
        input.outputSummary ?? null,
        new Date().toISOString()
      );

    return Number(result.lastInsertRowid);
  }

  public listToolInvocations(runId: string): ToolInvocationRecord[] {
    const rows = this.database
      .query(
        "SELECT id, run_id, assignment_id, tool_id, status, input_summary, output_summary, created_at FROM tool_invocations WHERE run_id = ? ORDER BY id ASC"
      )
      .all(runId) as Array<{
      id: number;
      run_id: string;
      assignment_id: string | null;
      tool_id: string;
      status: string;
      input_summary: string;
      output_summary: string | null;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      assignmentId: row.assignment_id,
      toolId: row.tool_id,
      status: row.status,
      inputSummary: row.input_summary,
      outputSummary: row.output_summary,
      createdAt: row.created_at
    }));
  }

  public appendMemory(input: AppendMemoryInput): number {
    const result = this.database
      .query(
        "INSERT INTO agent_memory (agent_callsign, tier, run_id, content, created_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(
        input.agentCallsign,
        input.tier,
        input.runId ?? null,
        input.content,
        new Date().toISOString()
      );

    return Number(result.lastInsertRowid);
  }

  public listMemory(agentCallsign: string, tier?: MemoryTier): AgentMemoryRecord[] {
    const rows = (
      tier
        ? this.database
            .query(
              "SELECT id, agent_callsign, tier, run_id, content, created_at FROM agent_memory WHERE agent_callsign = ? AND tier = ? ORDER BY id ASC"
            )
            .all(agentCallsign, tier)
        : this.database
            .query(
              "SELECT id, agent_callsign, tier, run_id, content, created_at FROM agent_memory WHERE agent_callsign = ? ORDER BY id ASC"
            )
            .all(agentCallsign)
    ) as Array<{
      id: number;
      agent_callsign: string;
      tier: MemoryTier;
      run_id: string | null;
      content: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      agentCallsign: row.agent_callsign,
      tier: row.tier,
      runId: row.run_id,
      content: row.content,
      createdAt: row.created_at
    }));
  }
}
