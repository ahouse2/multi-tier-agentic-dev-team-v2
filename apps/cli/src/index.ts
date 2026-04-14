import { existsSync, openSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import {
  loadWorkspaceConfig,
  RuntimeStore
} from "../../../packages/core/src/index";
import type { RuntimeConfig } from "../../../packages/core/src/index";
import { KnowledgeVault } from "../../../packages/knowledge/src/index";
import { OrchestratorEngine } from "../../../packages/orchestrator/src/index";
import { ToolRegistry } from "../../../packages/tools/src/index";
import {
  collectProviderHealth,
  ensurePiRuntime,
  OllamaProvider,
  OpenRouterProvider,
  PI_PACKAGE_VERSION,
  PiProvider
} from "../../../packages/providers/src/index";
import { validateWorkspace } from "../../../packages/testing/src/index";
import { requestJson } from "./net";
import { classifyTestOutcome } from "./test-policy";

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(import.meta.dir, "../../..");
const PI_RUNTIME_CACHE_DIR = process.env.HOME
  ? join(process.env.HOME, "Library", "Caches", "agentic", "pi-runtime", PI_PACKAGE_VERSION)
  : join(REPO_ROOT, ".agentic", "cache", "pi-runtime", PI_PACKAGE_VERSION);

type CommandName = "up" | "doctor" | "run" | "validate" | "shutdown" | "bootstrap-deps";

interface ParsedArgs {
  command: CommandName;
  flags: Record<string, string>;
}

interface BridgeRuntime {
  name: "oasis" | "mirofish";
  serviceDir: string;
  moduleName: string;
  host: string;
  port: number;
  python: string;
  extraEnv?: Record<string, string>;
}

interface ProcessInfo {
  pidFile: string;
  logFile: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv as [CommandName, ...string[]];
  if (!command) {
    throw new Error("A command is required: up, doctor, run, validate, shutdown, bootstrap-deps");
  }

  const flags: Record<string, string> = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      continue;
    }
    flags[token.slice(2)] = rest[index + 1] ?? "";
    index += 1;
  }

  return { command, flags };
}

function pidInfo(rootDir: string, name: string): ProcessInfo {
  const pidDir = join(rootDir, ".agentic", "pids");
  const logDir = join(rootDir, ".agentic", "logs");
  return {
    pidFile: join(pidDir, `${name}.pid`),
    logFile: join(logDir, `${name}.log`)
  };
}

async function ensureRuntimeDirs(rootDir: string): Promise<void> {
  await mkdir(join(rootDir, ".agentic", "pids"), { recursive: true });
  await mkdir(join(rootDir, ".agentic", "logs"), { recursive: true });
  await mkdir(join(rootDir, ".agentic", "artifacts"), { recursive: true });
}

async function writePid(rootDir: string, name: string, pid: number): Promise<void> {
  const info = pidInfo(rootDir, name);
  await ensureRuntimeDirs(rootDir);
  await writeFile(info.pidFile, `${pid}\n`, "utf8");
}

async function readPid(rootDir: string, name: string): Promise<number | null> {
  const info = pidInfo(rootDir, name);
  if (!existsSync(info.pidFile)) {
    return null;
  }

  const contents = await readFile(info.pidFile, "utf8");
  const parsed = Number(contents.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

async function createArtifact(runId: string, name: string, contents: string): Promise<string> {
  const artifactDir = join(REPO_ROOT, ".agentic", "artifacts", runId);
  await mkdir(artifactDir, { recursive: true });
  const artifactPath = join(artifactDir, name);
  await writeFile(artifactPath, contents, "utf8");
  return artifactPath;
}

async function writeEphemeralContext(name: string, contents: string): Promise<string> {
  const contextDir = join(REPO_ROOT, ".agentic", "contexts");
  await mkdir(contextDir, { recursive: true });
  const filePath = join(contextDir, name);
  await writeFile(filePath, contents, "utf8");
  return filePath;
}

function resolveBridgePython(serviceDir: string, fallback: string): string {
  const venvPython = join(serviceDir, ".venv", "bin", "python");
  return existsSync(venvPython) ? venvPython : fallback;
}

async function bridgeHealth(name: string, url: string, enabled: boolean): Promise<{ status: "ready" | "degraded" | "disabled" | "error"; detail: string }> {
  if (!enabled) {
    return { status: "disabled", detail: `${name} disabled in runtime config` };
  }

  try {
    const payload = await requestJson<Record<string, unknown>>(url, 3_000);
    const status = typeof payload.status === "string" ? payload.status : "degraded";
    const detail = JSON.stringify(payload);
    if (status === "ready" || status === "degraded") {
      return { status, detail };
    }
    return { status: "error", detail };
  } catch (error) {
    return {
      status: "error",
      detail: error instanceof Error ? error.message : `Unknown ${name} bridge error`
    };
  }
}

async function waitForBridge(url: string, timeoutMs = 8_000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      await requestJson<Record<string, unknown>>(url, 1_000);
      return;
    } catch {
      await Bun.sleep(250);
    }
  }

  throw new Error(`Timed out waiting for ${url}`);
}

async function startBridge(rootConfig: RuntimeConfig, runtime: BridgeRuntime): Promise<void> {
  const url = `http://${runtime.host}:${runtime.port}/health`;
  const health = await bridgeHealth(runtime.name, url, true);
  if (health.status === "ready" || health.status === "degraded") {
    return;
  }

  const python = resolveBridgePython(runtime.serviceDir, runtime.python);
  const info = pidInfo(rootConfig.rootDir, `${runtime.name}-bridge`);
  const logFd = openSync(info.logFile, "a");
  const child = spawn(
    python,
    ["-m", runtime.moduleName, "--host", runtime.host, "--port", String(runtime.port)],
    {
      cwd: runtime.serviceDir,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: {
        ...process.env,
        PYTHONPATH: join(runtime.serviceDir, "src"),
        ...(runtime.extraEnv ?? {})
      }
    }
  );

  child.unref();
  await writePid(rootConfig.rootDir, `${runtime.name}-bridge`, child.pid);
  await waitForBridge(url);
}

async function stopManagedProcess(rootDir: string, name: string): Promise<void> {
  const pid = await readPid(rootDir, name);
  if (!pid) {
    return;
  }

  try {
    process.kill(pid, "SIGTERM");
  } catch {
    // Ignore already-dead processes.
  }
}

async function detectTestCommand(repoPath: string): Promise<string | null> {
  const frontendPackagePath = join(repoPath, "frontend", "package.json");
  if (existsSync(frontendPackagePath)) {
    const frontendPackage = JSON.parse(await readFile(frontendPackagePath, "utf8")) as { scripts?: Record<string, string> };
    if (frontendPackage.scripts?.test) {
      return "npm --prefix frontend test -- --watchAll=false";
    }
  }

  const rootPackagePath = join(repoPath, "package.json");
  if (existsSync(rootPackagePath)) {
    const rootPackage = JSON.parse(await readFile(rootPackagePath, "utf8")) as { scripts?: Record<string, string> };
    if (rootPackage.scripts?.test) {
      return "npm test -- --watchAll=false";
    }
  }

  return null;
}

async function gatherRepoContext(repoPath: string): Promise<string> {
  const lines: string[] = [];
  const readmePath = join(repoPath, "README.md");
  if (existsSync(readmePath)) {
    const readme = await readFile(readmePath, "utf8");
    const heading = readme.split("\n").find((line) => line.trim().length > 0);
    if (heading) {
      lines.push(`README heading: ${heading.trim()}`);
    }
  }

  lines.push(`Has backend directory: ${existsSync(join(repoPath, "backend"))}`);
  lines.push(`Has frontend directory: ${existsSync(join(repoPath, "frontend"))}`);

  const frontendPackagePath = join(repoPath, "frontend", "package.json");
  if (existsSync(frontendPackagePath)) {
    const manifest = JSON.parse(await readFile(frontendPackagePath, "utf8")) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    lines.push(`Frontend scripts: ${Object.keys(manifest.scripts ?? {}).join(", ") || "none"}`);
    lines.push(`Frontend dependency count: ${Object.keys(manifest.dependencies ?? {}).length}`);
  }

  lines.push(`Has backend tests directory: ${existsSync(join(repoPath, "backend", "tests"))}`);
  const topEntries = await Bun.$`find ${repoPath} -maxdepth 2 -mindepth 1 | sed -n '1,10p'`.text();
  lines.push("Top-level entries:");
  lines.push(topEntries.trim());

  return lines.join("\n\n");
}

async function runShell(command: string, cwd: string, timeoutMs = 600_000): Promise<{ exitCode: number; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("/bin/zsh", ["-lc", command], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024
    });
    return {
      exitCode: 0,
      output: `${stdout}${stderr}`.trim()
    };
  } catch (error) {
    if (error && typeof error === "object" && "stdout" in error && "stderr" in error) {
      const typed = error as { stdout?: string; stderr?: string; code?: number };
      return {
        exitCode: typed.code ?? 1,
        output: `${typed.stdout ?? ""}${typed.stderr ?? ""}`.trim()
      };
    }

    return {
      exitCode: 1,
      output: error instanceof Error ? error.message : "Unknown shell command error"
    };
  }
}

async function bootstrapDependencies(): Promise<void> {
  const oasisDir = join(REPO_ROOT, "services", "oasis-bridge");
  const mirofishDir = join(REPO_ROOT, "services", "mirofish-bridge");
  const mirofishVendor = join(REPO_ROOT, "vendor", "MiroFish");

  await ensurePiRuntime(REPO_ROOT, runShell, PI_RUNTIME_CACHE_DIR);
  await runShell("python3.11 -m venv .venv && .venv/bin/pip install -e .", oasisDir);
  await runShell("python3.11 -m venv .venv && .venv/bin/pip install -e .", mirofishDir);

  if (!existsSync(mirofishVendor)) {
    await runShell(
      `git clone --depth 1 https://github.com/666ghj/MiroFish.git ${JSON.stringify(mirofishVendor)}`,
      REPO_ROOT,
      900_000
    );
  }

  console.log(JSON.stringify({ ok: true, action: "bootstrap-deps" }, null, 2));
}

async function buildRuntime() {
  const workspace = await loadWorkspaceConfig({ cwd: REPO_ROOT });
  const config = workspace.runtime;
  const store = new RuntimeStore(config.databasePath);
  store.initialize();
  const vault = new KnowledgeVault(config.vaultPath);
  await vault.ensureReady();
  const orchestrator = new OrchestratorEngine(store, workspace.org);
  const tools = new ToolRegistry(workspace.tools.tools);

  if (workspace.tools.tools.some((tool) => tool.id === "knowledge.search")) {
    tools.registerHandler("knowledge.search", async ({ query }) => {
      return vault.search(String(query ?? ""));
    });
  }
  if (workspace.tools.tools.some((tool) => tool.id === "knowledge.read_note")) {
    tools.registerHandler("knowledge.read_note", async ({ path }) => {
      return vault.readNote(String(path ?? ""));
    });
  }
  if (workspace.tools.tools.some((tool) => tool.id === "knowledge.write_note")) {
    tools.registerHandler("knowledge.write_note", async (input) => {
      return vault.writeNote({
        kind: String(input.kind ?? "note") as "run" | "decision" | "brief" | "note",
        slug: String(input.slug ?? ""),
        title: String(input.title ?? ""),
        body: String(input.body ?? ""),
        tags: Array.isArray(input.tags)
          ? input.tags.filter((tag): tag is string => typeof tag === "string")
          : []
      });
    });
  }
  if (workspace.tools.tools.some((tool) => tool.id === "knowledge.append_summary")) {
    tools.registerHandler("knowledge.append_summary", async (input) => {
      return vault.appendRunSummary({
        runId: String(input.runId ?? ""),
        title: String(input.title ?? ""),
        summary: String(input.summary ?? ""),
        stubRegisterPath: String(input.stubRegisterPath ?? "")
      });
    });
  }
  if (workspace.tools.tools.some((tool) => tool.id === "knowledge.link_artifact")) {
    tools.registerHandler("knowledge.link_artifact", async (input) => {
      await vault.linkArtifact(
        String(input.notePath ?? ""),
        String(input.artifactPath ?? ""),
        String(input.label ?? "artifact")
      );
      return { ok: true };
    });
  }

  const piBinary = await ensurePiRuntime(REPO_ROOT, runShell, PI_RUNTIME_CACHE_DIR);
  const providers = {
    ollama: new OllamaProvider({
      baseUrl: config.providers.ollama.baseUrl,
      chatModel: config.providers.ollama.chatModel
    }),
    openrouter: new OpenRouterProvider({
      baseUrl: config.providers.openrouter.baseUrl,
      model: config.providers.openrouter.chatModel
    }),
    pi: new PiProvider({
      binaryPath: piBinary,
      provider: config.providers.pi.provider,
      model: config.providers.pi.model,
      thinking: "minimal",
      timeoutMs: 90_000
    })
  };

  return { workspace, config, store, vault, orchestrator, tools, providers };
}

async function handleUp(): Promise<void> {
  const { config } = await buildRuntime();
  await ensureRuntimeDirs(config.rootDir);

  await startBridge(config, {
    name: "oasis",
    serviceDir: join(REPO_ROOT, "services", "oasis-bridge"),
    moduleName: "oasis_bridge",
    host: config.bridges.oasis.host,
    port: config.bridges.oasis.port,
    python: config.bridges.oasis.python
  });
  await startBridge(config, {
    name: "mirofish",
    serviceDir: join(REPO_ROOT, "services", "mirofish-bridge"),
    moduleName: "mirofish_bridge",
    host: config.bridges.mirofish.host,
    port: config.bridges.mirofish.port,
    python: config.bridges.mirofish.python,
    extraEnv: {
      AGENTIC_MIROFISH_HOME: config.bridges.mirofish.home
    }
  });

  const report = await handleDoctor(true);
  console.log(JSON.stringify(report, null, 2));
}

async function handleDoctor(internal = false) {
  const { config, providers } = await buildRuntime();

  const report = await collectProviderHealth({
    ollama: () => providers.ollama.health(),
    openrouter: () => providers.openrouter.health(),
    pi: () => providers.pi.health(),
    oasis: () => bridgeHealth(
      "oasis",
      `http://${config.bridges.oasis.host}:${config.bridges.oasis.port}/health`,
      config.bridges.oasis.enabled
    ),
    mirofish: () => bridgeHealth(
      "mirofish",
      `http://${config.bridges.mirofish.host}:${config.bridges.mirofish.port}/health`,
      config.bridges.mirofish.enabled
    )
  });

  if (!internal) {
    console.log(JSON.stringify(report, null, 2));
  }

  return report;
}

async function handleValidate(): Promise<number> {
  const validation = await validateWorkspace(REPO_ROOT);
  console.log(JSON.stringify(validation, null, 2));
  return validation.ok ? 0 : 1;
}

async function handleRun(flags: Record<string, string>): Promise<number> {
  const runtime = await buildRuntime();
  const repoPath = resolve(flags.repo || runtime.config.defaultRepo);
  const task = flags.task || "Review the repository, produce a concrete next-step plan, and suggest a patch-worthy change.";
  const mode = (flags.mode || "review") as "review" | "execute" | "validate" | "doctor";

  const taskId = runtime.store.createTask({
    role: "planner",
    title: task,
    targetRepo: repoPath,
    prompt: task,
    metadata: { repoPath, mode }
  });
  const runId = runtime.store.createRun(taskId, mode);

  try {
    runtime.store.appendEvent(runId, "run.started", { repoPath, task, mode });
    const topology = runtime.orchestrator.bootstrapRun(runId, task, task);
    runtime.store.appendEvent(runId, "orchestration.bootstrap.completed", topology);
    const vaultContext = await runtime.tools.invoke("orchestrator", "knowledge.search", {
      query: basename(repoPath)
    }) as Awaited<ReturnType<KnowledgeVault["search"]>>;
    runtime.store.appendEvent(runId, "vault.context", { hits: vaultContext.hits.length });

    const repoContext = [
      `Repository: ${repoPath}`,
      `Mode: ${mode}`,
      `Task: ${task}`,
      "",
      "Known knowledge hits:",
      ...vaultContext.hits.slice(0, 3).map((hit) => `- ${hit.path}:${hit.line} ${hit.snippet}`),
      "",
      await gatherRepoContext(repoPath)
    ].join("\n");

    const contextPath = await writeEphemeralContext(`${runId}-repo-context.md`, repoContext);

    const piPrompt = [
      `Repository: ${repoPath}`,
      `Mode: ${mode}`,
      `Task: ${task}`,
      "",
      `Use the attached repository summary at @${contextPath} as the source of repo context.`,
      "",
      "Return concise markdown with exactly these sections in this order:",
      "## Assessment",
      "## Commands",
      "## Proposed Changes",
      "## Risks",
      "",
      "Constraints:",
      "- Maximum 1 bullet per section.",
      "- Maximum 1 command line in Commands.",
      "- Recommend one concrete next step, not a list of options.",
      "- Do not include code fences.",
      "- Keep the entire response under 180 words.",
      "- Do not suggest adding dependencies unless directly justified by the provided context."
    ].join("\n");

    const piResult = await runtime.providers.pi.chat([
      {
        role: "system",
        content: "You are the execution adapter for a production-intent orchestration system. Be concrete, concise, and repo-aware."
      }
    ], piPrompt, [contextPath]);
    const piArtifact = await createArtifact(runId, "pi-output.md", piResult.content);
    runtime.store.addArtifact(runId, "pi-output", piArtifact, "Pi execution output");
    runtime.store.appendEvent(runId, "pi.completed", { artifact: piArtifact });

    const testCommand = await detectTestCommand(repoPath);
    if (testCommand) {
      const testResult = await runShell(testCommand, repoPath);
      const testArtifact = await createArtifact(
        runId,
        "test-output.txt",
        [`$ ${testCommand}`, "", testResult.output].join("\n")
      );
      runtime.store.addArtifact(runId, "test-output", testArtifact, testCommand);
      runtime.store.appendEvent(runId, "tests.completed", {
        command: testCommand,
        exitCode: testResult.exitCode,
        status: classifyTestOutcome(mode, testResult.exitCode, testResult.output).status,
        artifact: testArtifact
      });
      const testOutcome = classifyTestOutcome(mode, testResult.exitCode, testResult.output);
      if (testOutcome.shouldFailRun) {
        throw new Error(`Test command failed: ${testCommand}`);
      }
    } else {
      runtime.store.appendEvent(runId, "tests.skipped", {
        reason: "No supported test command detected"
      });
    }

    const summaryPath = await runtime.tools.invoke("orchestrator", "knowledge.append_summary", {
      runId,
      title: `Run ${runId}`,
      summary: `Completed ${mode} workflow for ${repoPath}`,
      stubRegisterPath: join(REPO_ROOT, "docs", "stub-register.md")
    }) as string;
    runtime.store.addApproval(runId, "merge", false, "human-required");
    runtime.store.appendEvent(runId, "summary.written", { path: summaryPath });
    runtime.store.finishRun(runId, "completed");
    console.log(JSON.stringify({ ok: true, runId, summaryPath }, null, 2));
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown run error";
    runtime.store.appendEvent(runId, "run.failed", { message });
    runtime.store.finishRun(runId, "failed");
    console.error(JSON.stringify({ ok: false, runId, error: message }, null, 2));
    return 1;
  }
}

async function handleShutdown(): Promise<void> {
  const { config } = await buildRuntime();
  await stopManagedProcess(config.rootDir, "oasis-bridge");
  await stopManagedProcess(config.rootDir, "mirofish-bridge");

  console.log(JSON.stringify({ ok: true, action: "shutdown" }, null, 2));
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(Bun.argv.slice(2));

  switch (command) {
    case "bootstrap-deps":
      await bootstrapDependencies();
      break;
    case "up":
      await handleUp();
      break;
    case "doctor":
      await handleDoctor();
      break;
    case "run":
      process.exitCode = await handleRun(flags);
      break;
    case "validate":
      process.exitCode = await handleValidate();
      break;
    case "shutdown":
      await handleShutdown();
      break;
    default:
      throw new Error(`Unsupported command: ${command satisfies never}`);
  }
}

void main();
