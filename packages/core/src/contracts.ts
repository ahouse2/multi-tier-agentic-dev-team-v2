export type AgentRole = "planner" | "worker" | "tester" | "docs" | "research";
export type RunMode = "review" | "execute" | "validate" | "doctor";
export type HealthStatus = "ready" | "degraded" | "disabled" | "error";
export type ToolCallerScope = "orchestrator" | "lead" | "specialist";

export interface OllamaConfig {
  enabled: boolean;
  baseUrl: string;
  chatModel: string;
  embedModel: string;
}

export interface OpenRouterConfig {
  enabled: boolean;
  baseUrl: string;
  chatModel: string;
}

export interface PiConfig {
  enabled: boolean;
  provider: string;
  model: string;
  sessionDir: string;
}

export interface BridgeConfig {
  enabled: boolean;
  host: string;
  port: number;
  python: string;
}

export interface MiroFishBridgeConfig extends BridgeConfig {
  home: string;
}

export interface ApprovalPolicy {
  allowBranchWrites: boolean;
  allowCommit: boolean;
  allowMerge: boolean;
  allowDeploy: boolean;
}

export interface ApiConfig {
  host: string;
  port: number;
}

export interface EventStreamConfig {
  enabled: boolean;
  heartbeatMs: number;
}

export interface RuntimeConfig {
  rootDir: string;
  vaultPath: string;
  defaultRepo: string;
  databasePath: string;
  api: ApiConfig;
  eventStream: EventStreamConfig;
  providers: {
    ollama: OllamaConfig;
    openrouter: OpenRouterConfig;
    pi: PiConfig;
  };
  bridges: {
    oasis: BridgeConfig;
    mirofish: MiroFishBridgeConfig;
  };
  approvalPolicy: ApprovalPolicy;
}

export interface AgentRosterEntry {
  callsign: string;
  dossier: string;
}

export interface TeamRoster {
  name: string;
  lead: AgentRosterEntry;
  specialists: AgentRosterEntry[];
}

export interface OrgConfig {
  dossierRoot: string;
  orchestrator: AgentRosterEntry;
  teams: TeamRoster[];
}

export interface ToolDefinition {
  id: string;
  kind: string;
  description: string;
  callerScopes: ToolCallerScope[];
  tags: string[];
  timeoutMs: number;
  retryCount: number;
  costClass: string;
  enabled: boolean;
}

export interface ToolRegistryConfig {
  tools: ToolDefinition[];
}

export interface WorkspaceConfig {
  rootDir: string;
  runtime: RuntimeConfig;
  org: OrgConfig;
  tools: ToolRegistryConfig;
}

export interface JobEnvelope {
  role: AgentRole;
  targetRepo: string;
  title: string;
  prompt: string;
  mode?: RunMode;
  metadata?: Record<string, unknown>;
}

export interface TaskRecord extends JobEnvelope {
  id: string;
  createdAt: string;
}

export interface RunRecord {
  id: string;
  taskId: string;
  mode: RunMode;
  status: "pending" | "running" | "completed" | "failed";
  startedAt: string;
  finishedAt: string | null;
}

export interface EventRecord {
  id: number;
  runId: string;
  eventType: string;
  payload: string;
  createdAt: string;
}

export interface ArtifactRecord {
  id: number;
  runId: string;
  kind: string;
  path: string;
  summary: string;
  createdAt: string;
}

export interface ApprovalRecord {
  id: number;
  runId: string;
  action: string;
  approved: boolean;
  actor: string;
  createdAt: string;
}

export type AssignmentStatus = "pending" | "in_progress" | "blocked" | "completed" | "failed";
export type MemoryTier = "short" | "medium" | "long";

export interface AssignmentRecord {
  id: string;
  runId: string;
  teamName: string;
  agentCallsign: string;
  role: string;
  title: string;
  status: AssignmentStatus;
  parentAssignmentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadRecord {
  id: string;
  runId: string;
  channel: string;
  topic: string;
  createdAt: string;
}

export interface ThreadMessageRecord {
  id: string;
  threadId: string;
  assignmentId: string | null;
  authorCallsign: string;
  kind: string;
  body: string;
  createdAt: string;
}

export interface ToolInvocationRecord {
  id: number;
  runId: string;
  assignmentId: string | null;
  toolId: string;
  status: string;
  inputSummary: string;
  outputSummary: string | null;
  createdAt: string;
}

export interface AgentMemoryRecord {
  id: number;
  agentCallsign: string;
  tier: MemoryTier;
  runId: string | null;
  content: string;
  createdAt: string;
}

export interface StubRegistration {
  path: string;
  symbolOrCapability: string;
  type: string;
  runtimeImpact: string;
  blockerStatus: string;
  owner: string;
  exitCriteria: string;
  introducedBy: string;
}

export interface StubFinding {
  path: string;
  line: number;
  term: string;
  content: string;
}

export interface StubValidationResult {
  ok: boolean;
  registered: StubRegistration[];
  unregistered: StubFinding[];
}

export interface ProviderHealthDetail {
  status: HealthStatus;
  detail: string;
}

export interface ProviderHealthReport {
  providers: Record<string, ProviderHealthDetail>;
  summary: Record<HealthStatus, number>;
}

export interface RunSummaryInput {
  runId: string;
  title: string;
  summary: string;
  stubRegisterPath: string;
}
