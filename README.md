# Multi-Tier Agentic Dev Team

Production-intent orchestration stack for planner, worker, tester, documentation, and research flows with SQLite state, Obsidian-backed run notes, a Pi execution adapter, and local bridge processes for OASIS and MiroFish.

## Current State

- The shipped surface is still CLI-first, but the repo now includes `bun run api` for a local control-plane API and `bun run ui` for the React/Vite dashboard.
- The browser UI currently shows health, orchestrator/team topology, and recent runs from the local API surface.
- The CLI command path currently loads `config/runtime.yaml`.
- The CLI now loads `config/org.yaml` and uses it to materialize orchestrator, team, and specialist topology into SQLite at run start.
- The CLI now loads `config/tools.yaml` and routes Obsidian knowledge operations through the central tool registry.
- SQLite remains the system of record for tasks, runs, events, artifacts, approvals, and stub tracking.
- Obsidian remains the human-readable knowledge surface for decisions, briefs, and run summaries.

## Config Surface

### `config/runtime.yaml`

`runtime.yaml` is the active runtime config. It defines:

- the writable Obsidian vault path
- the default target repository
- the SQLite database path
- the reserved API and event-stream surface
- Ollama, OpenRouter, and Pi provider settings
- OASIS and MiroFish bridge settings
- the approval policy recorded with each run

The old `runtime.json` file is no longer the source of truth.

### `config/org.yaml`

`org.yaml` defines the orchestrator and team roster metadata for the workspace loader:

- `dossierRoot`
- the orchestrator callsign and dossier path
- team names
- team lead and specialist dossier paths

The current CLI uses this roster during `run` to create the multi-team topology for the active run in SQLite before Pi is invoked.

### `config/tools.yaml`

`tools.yaml` defines the tool registry metadata for the workspace loader:

- tool id, kind, and description
- caller scopes
- tags
- timeout and retry policy
- cost class
- enabled state

The current CLI consumes the knowledge-tool entries from this registry and invokes vault operations through the central tool registry during `run`.

### Environment Overrides

`.env.example` now mirrors the full runtime override surface read by `packages/core/src/config.ts`, including:

- SQLite, API host/port, and event-stream settings
- provider enable flags, models, base URLs, and Pi session directory
- bridge enable flags and local bridge process settings
- `OPENROUTER_API_KEY` for the optional OpenRouter path

## Required Obsidian Integration

Obsidian is not optional in the current runtime path.

- `vaultPath` in `config/runtime.yaml` or `AGENTIC_VAULT_PATH` must point to a writable local vault.
- The runtime creates `engineering-stack/decisions`, `engineering-stack/briefs`, `engineering-stack/notes`, and `engineering-stack/runs` inside that vault.
- `bun run run` searches the vault using the target repository basename before it asks Pi for an assessment.
- `bun run run` appends a run summary to `engineering-stack/runs/<run-id>.md`.

If the vault path is missing or not writable, the runtime commands that build the runtime (`up`, `doctor`, `run`, and `shutdown`) will not have a valid vault integration to work with.

## Local-Only Launch

- There is no hosted control plane. All orchestrator commands run from the local machine against local files.
- `bun run up` starts the OASIS and MiroFish bridge processes locally as managed subprocesses.
- `bun run shutdown` stops those managed local bridge processes.
- Ollama is the local model endpoint expected by the checked-in runtime config.
- OpenRouter is still present as an optional provider path. If you keep the sample Pi provider settings and supply `OPENROUTER_API_KEY`, Pi can make outbound requests even though the orchestrator itself is launched locally.

## Current Command Flow

1. `bun run deps:bootstrap`
   Installs the vendored Pi runtime, creates Python virtual environments for the bridge services, and clones `vendor/MiroFish` if it is not already present.
2. `bun run up`
   Loads `config/runtime.yaml`, initializes SQLite and the Obsidian vault paths, starts the OASIS and MiroFish bridge processes, then prints the same health report returned by `doctor`.
3. `bun run doctor`
   Reports health for Ollama, OpenRouter, Pi, and both local bridges.
4. `bun run run -- --repo /path/to/repo --mode review --task "..."`
   Creates a task and run in SQLite, materializes the orchestrator/team/specialist topology from `config/org.yaml`, searches the vault through the tool registry, gathers a lightweight repository summary, writes ephemeral context into `.agentic/contexts`, runs the Pi adapter, stores artifacts under `.agentic/artifacts/<run-id>/`, attempts one detected test command, writes a vault run summary, and records a human-required merge approval.
5. `bun run validate`
   Validates the workspace-level checks that exist today, including stub-register coverage and run-summary linkage.
6. `bun run shutdown`
   Stops the managed OASIS and MiroFish bridge processes.
7. `bun run api`
   Starts the local API process on the host and port defined in `config/runtime.yaml`.
8. `bun run ui`
   Starts the local React/Vite dashboard in `apps/web`.

## Review-Mode Test Behavior

- In `review` mode, a detected test command that reports `No tests found` is recorded as a skipped finding instead of failing the run.
- In stricter modes, non-zero test exits still fail the run.
- The current test-command detection is narrow: it checks `frontend/package.json` first, then the repository root `package.json`, and only uses those `test` scripts if they exist.

## Runtime Notes

- The `api` and `eventStream` sections are part of the runtime config surface. `bun run api` starts the local API process, while `bun run ui` starts the browser dashboard separately.
- Provider `enabled` flags are part of the config schema, but the current CLI still constructs the provider clients directly and uses Pi as the active execution adapter.
- Bridge `enabled` flags are surfaced in config and doctor reporting, but `bun run up` still attempts to start both bridge services in the current implementation.
