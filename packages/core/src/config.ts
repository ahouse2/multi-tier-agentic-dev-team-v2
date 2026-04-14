import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, isAbsolute, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import type {
  OrgConfig,
  RuntimeConfig,
  ToolRegistryConfig,
  WorkspaceConfig
} from "./contracts";

interface LoadRuntimeConfigOptions {
  cwd?: string;
  configPath?: string;
  env?: Record<string, string | undefined>;
}

type RawRuntimeConfig = Omit<RuntimeConfig, "rootDir">;
type RawOrgConfig = OrgConfig;
type RawToolRegistryConfig = ToolRegistryConfig;

function resolvePath(rootDir: string, input: string): string {
  return isAbsolute(input) ? input : resolve(rootDir, input);
}

function booleanFromEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }

  return value === "1" || value.toLowerCase() === "true" || value.toLowerCase() === "yes";
}

function numberFromEnv(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveConfigPath(rootDir: string, explicitPath: string | undefined, candidates: string[]): string {
  if (explicitPath) {
    return explicitPath;
  }

  for (const candidate of candidates) {
    const candidatePath = join(rootDir, "config", candidate);
    if (existsSync(candidatePath)) {
      return candidatePath;
    }
  }

  return join(rootDir, "config", candidates[0] ?? "runtime.yaml");
}

async function loadStructuredConfig<T>(configPath: string): Promise<T> {
  const content = await readFile(configPath, "utf8");
  const extension = extname(configPath).toLowerCase();

  if (extension === ".yaml" || extension === ".yml") {
    return parseYaml(content) as T;
  }

  return JSON.parse(content) as T;
}

function mapRuntimeConfig(
  rootDir: string,
  raw: RawRuntimeConfig,
  env: Record<string, string | undefined>
): RuntimeConfig {
  const databasePath = resolvePath(rootDir, env.AGENTIC_DB_PATH ?? raw.databasePath);
  const vaultPath = resolvePath(rootDir, env.AGENTIC_VAULT_PATH ?? raw.vaultPath);
  const defaultRepo = resolvePath(rootDir, env.AGENTIC_DEFAULT_REPO ?? raw.defaultRepo);

  return {
    rootDir,
    vaultPath,
    defaultRepo,
    databasePath,
    api: {
      host: env.AGENTIC_API_HOST ?? raw.api.host,
      port: numberFromEnv(env.AGENTIC_API_PORT, raw.api.port)
    },
    eventStream: {
      enabled: booleanFromEnv(env.AGENTIC_EVENT_STREAM_ENABLED, raw.eventStream.enabled),
      heartbeatMs: numberFromEnv(env.AGENTIC_EVENT_STREAM_HEARTBEAT_MS, raw.eventStream.heartbeatMs)
    },
    providers: {
      ollama: {
        enabled: booleanFromEnv(env.AGENTIC_OLLAMA_ENABLED, raw.providers.ollama.enabled),
        baseUrl: env.AGENTIC_OLLAMA_BASE_URL ?? raw.providers.ollama.baseUrl,
        chatModel: env.AGENTIC_OLLAMA_CHAT_MODEL ?? raw.providers.ollama.chatModel,
        embedModel: env.AGENTIC_OLLAMA_EMBED_MODEL ?? raw.providers.ollama.embedModel
      },
      openrouter: {
        enabled: booleanFromEnv(env.AGENTIC_OPENROUTER_ENABLED, raw.providers.openrouter.enabled),
        baseUrl: env.AGENTIC_OPENROUTER_BASE_URL ?? raw.providers.openrouter.baseUrl,
        chatModel: env.AGENTIC_OPENROUTER_MODEL ?? raw.providers.openrouter.chatModel
      },
      pi: {
        enabled: booleanFromEnv(env.AGENTIC_PI_ENABLED, raw.providers.pi.enabled),
        provider: env.AGENTIC_PI_PROVIDER ?? raw.providers.pi.provider,
        model: env.AGENTIC_PI_MODEL ?? raw.providers.pi.model,
        sessionDir: resolvePath(rootDir, env.AGENTIC_PI_SESSION_DIR ?? raw.providers.pi.sessionDir)
      }
    },
    bridges: {
      oasis: {
        enabled: booleanFromEnv(env.AGENTIC_OASIS_ENABLED, raw.bridges.oasis.enabled),
        host: env.AGENTIC_OASIS_HOST ?? raw.bridges.oasis.host,
        port: Number(env.AGENTIC_OASIS_PORT ?? raw.bridges.oasis.port),
        python: env.AGENTIC_OASIS_PYTHON ?? raw.bridges.oasis.python
      },
      mirofish: {
        enabled: booleanFromEnv(env.AGENTIC_MIROFISH_ENABLED, raw.bridges.mirofish.enabled),
        host: env.AGENTIC_MIROFISH_HOST ?? raw.bridges.mirofish.host,
        port: Number(env.AGENTIC_MIROFISH_PORT ?? raw.bridges.mirofish.port),
        python: env.AGENTIC_MIROFISH_PYTHON ?? raw.bridges.mirofish.python,
        home: resolvePath(rootDir, env.AGENTIC_MIROFISH_HOME ?? raw.bridges.mirofish.home)
      }
    },
    approvalPolicy: raw.approvalPolicy
  };
}

export async function loadRuntimeConfig(
  options: LoadRuntimeConfigOptions = {}
): Promise<RuntimeConfig> {
  const rootDir = options.cwd ?? process.cwd();
  const configPath = resolveConfigPath(rootDir, options.configPath, [
    "runtime.yaml",
    "runtime.yml",
    "runtime.json"
  ]);
  const env = options.env ?? process.env;
  const raw = await loadStructuredConfig<RawRuntimeConfig>(configPath);

  return mapRuntimeConfig(rootDir, raw, env);
}

export async function loadOrgConfig(options: Pick<LoadRuntimeConfigOptions, "cwd"> & {
  configPath?: string;
} = {}): Promise<OrgConfig> {
  const rootDir = options.cwd ?? process.cwd();
  const configPath = resolveConfigPath(rootDir, options.configPath, ["org.yaml", "org.yml"]);
  const raw = await loadStructuredConfig<RawOrgConfig>(configPath);

  return {
    dossierRoot: resolvePath(rootDir, raw.dossierRoot),
    orchestrator: {
      callsign: raw.orchestrator.callsign,
      dossier: resolvePath(rootDir, raw.orchestrator.dossier)
    },
    teams: raw.teams.map((team) => ({
      name: team.name,
      lead: {
        callsign: team.lead.callsign,
        dossier: resolvePath(rootDir, team.lead.dossier)
      },
      specialists: team.specialists.map((specialist) => ({
        callsign: specialist.callsign,
        dossier: resolvePath(rootDir, specialist.dossier)
      }))
    }))
  };
}

export async function loadToolRegistryConfig(options: Pick<LoadRuntimeConfigOptions, "cwd"> & {
  configPath?: string;
} = {}): Promise<ToolRegistryConfig> {
  const rootDir = options.cwd ?? process.cwd();
  const configPath = resolveConfigPath(rootDir, options.configPath, ["tools.yaml", "tools.yml"]);
  const raw = await loadStructuredConfig<RawToolRegistryConfig>(configPath);

  return {
    tools: raw.tools.map((tool) => ({
      id: tool.id,
      kind: tool.kind,
      description: tool.description,
      callerScopes: [...tool.callerScopes],
      tags: [...tool.tags],
      timeoutMs: tool.timeoutMs,
      retryCount: tool.retryCount,
      costClass: tool.costClass,
      enabled: tool.enabled
    }))
  };
}

export async function loadWorkspaceConfig(
  options: LoadRuntimeConfigOptions = {}
): Promise<WorkspaceConfig> {
  const rootDir = options.cwd ?? process.cwd();
  const runtime = await loadRuntimeConfig(options);
  const org = await loadOrgConfig({ cwd: rootDir });
  const tools = await loadToolRegistryConfig({ cwd: rootDir });

  return {
    rootDir,
    runtime,
    org,
    tools
  };
}
