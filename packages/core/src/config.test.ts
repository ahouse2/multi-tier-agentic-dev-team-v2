import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { loadRuntimeConfig, loadWorkspaceConfig } from "./config";

describe("loadRuntimeConfig", () => {
  test("loads runtime.yaml and applies environment overrides", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-config-"));
    const configDir = join(root, "config");
    mkdirSync(configDir, { recursive: true });
    const configPath = join(configDir, "runtime.yaml");

    writeFileSync(
      configPath,
      [
        "vaultPath: ./knowledge-vault",
        "defaultRepo: ./repos/example",
        "databasePath: .agentic/runtime.sqlite",
        "api:",
        "  host: 127.0.0.1",
        "  port: 4100",
        "eventStream:",
        "  enabled: true",
        "  heartbeatMs: 5000",
        "providers:",
        "  ollama:",
        "    enabled: true",
        "    baseUrl: http://127.0.0.1:11434",
        "    chatModel: llama3:latest",
        "    embedModel: nomic-embed-text:latest",
        "  openrouter:",
        "    enabled: true",
        "    baseUrl: https://openrouter.ai/api/v1",
        "    chatModel: openrouter/free",
        "  pi:",
        "    enabled: true",
        "    provider: openrouter",
        "    model: openrouter/openai/gpt-oss-20b:free",
        "    sessionDir: .agentic/pi-sessions",
        "bridges:",
        "  oasis:",
        "    enabled: true",
        "    host: 127.0.0.1",
        "    port: 8781",
        "    python: python3.11",
        "  mirofish:",
        "    enabled: true",
        "    host: 127.0.0.1",
        "    port: 8782",
        "    python: python3.11",
        "    home: vendor/MiroFish",
        "approvalPolicy:",
        "  allowBranchWrites: true",
        "  allowCommit: true",
        "  allowMerge: false",
        "  allowDeploy: false",
        ""
      ].join("\n")
    );

    const config = await loadRuntimeConfig({
      cwd: root,
      configPath,
      env: {
        AGENTIC_VAULT_PATH: "/tmp/override-vault",
        AGENTIC_PI_MODEL: "openrouter/override",
        AGENTIC_API_PORT: "4123"
      }
    });

    expect(config.vaultPath).toBe("/tmp/override-vault");
    expect(config.providers.pi.model).toBe("openrouter/override");
    expect(config.api.port).toBe(4123);
    expect(config.defaultRepo).toBe(resolve(root, "repos/example"));
    expect(config.providers.pi.sessionDir).toBe(resolve(root, ".agentic/pi-sessions"));
    expect(config.bridges.oasis.port).toBe(8781);
  });
});

describe("loadWorkspaceConfig", () => {
  test("loads runtime, org, and tools yaml files into a single workspace config", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-workspace-config-"));
    const configDir = join(root, "config");
    mkdirSync(configDir, { recursive: true });

    writeFileSync(
      join(configDir, "runtime.yaml"),
      [
        "vaultPath: ./knowledge-vault",
        "defaultRepo: ./repos/example",
        "databasePath: .agentic/runtime.sqlite",
        "api:",
        "  host: 127.0.0.1",
        "  port: 4100",
        "eventStream:",
        "  enabled: true",
        "  heartbeatMs: 3000",
        "providers:",
        "  ollama:",
        "    enabled: true",
        "    baseUrl: http://127.0.0.1:11434",
        "    chatModel: llama3:latest",
        "    embedModel: nomic-embed-text:latest",
        "  openrouter:",
        "    enabled: true",
        "    baseUrl: https://openrouter.ai/api/v1",
        "    chatModel: openrouter/free",
        "  pi:",
        "    enabled: true",
        "    provider: openrouter",
        "    model: openrouter/openai/gpt-oss-20b:free",
        "    sessionDir: .agentic/pi-sessions",
        "bridges:",
        "  oasis:",
        "    enabled: true",
        "    host: 127.0.0.1",
        "    port: 8781",
        "    python: python3.11",
        "  mirofish:",
        "    enabled: true",
        "    host: 127.0.0.1",
        "    port: 8782",
        "    python: python3.11",
        "    home: vendor/MiroFish",
        "approvalPolicy:",
        "  allowBranchWrites: true",
        "  allowCommit: true",
        "  allowMerge: false",
        "  allowDeploy: false",
        ""
      ].join("\n")
    );

    writeFileSync(
      join(configDir, "org.yaml"),
      [
        "dossierRoot: org/teams",
        "orchestrator:",
        "  callsign: Atlas",
        "  dossier: org/teams/orchestrator/atlas.md",
        "teams:",
        "  - name: Architecture",
        "    lead:",
        "      callsign: Kepler",
        "      dossier: org/teams/architecture/lead.md",
        "    specialists:",
        "      - callsign: Lattice",
        "        dossier: org/teams/architecture/specialists/lattice.md",
        "      - callsign: Vector",
        "        dossier: org/teams/architecture/specialists/vector.md",
        ""
      ].join("\n")
    );

    writeFileSync(
      join(configDir, "tools.yaml"),
      [
        "tools:",
        "  - id: knowledge.search",
        "    kind: knowledge",
        "    description: Search the local Obsidian vault",
        "    callerScopes: [orchestrator, lead, specialist]",
        "    tags: [knowledge, obsidian]",
        "    timeoutMs: 5000",
        "    retryCount: 1",
        "    costClass: free",
        "    enabled: true",
        "  - id: bridge.mirofish",
        "    kind: bridge",
        "    description: Execute MiroFish simulations",
        "    callerScopes: [orchestrator, lead]",
        "    tags: [bridge, simulation]",
        "    timeoutMs: 15000",
        "    retryCount: 2",
        "    costClass: free",
        "    enabled: true",
        ""
      ].join("\n")
    );

    const workspace = await loadWorkspaceConfig({ cwd: root });

    expect(workspace.rootDir).toBe(root);
    expect(workspace.runtime.eventStream.heartbeatMs).toBe(3000);
    expect(workspace.org.orchestrator.callsign).toBe("Atlas");
    expect(workspace.org.dossierRoot).toBe(resolve(root, "org/teams"));
    expect(workspace.org.teams[0]?.lead.dossier).toBe(resolve(root, "org/teams/architecture/lead.md"));
    expect(workspace.tools.tools.map((tool) => tool.id)).toEqual(["knowledge.search", "bridge.mirofish"]);
    expect(workspace.tools.tools[0]?.callerScopes).toContain("specialist");
  });
});
