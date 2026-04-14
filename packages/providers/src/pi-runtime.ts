import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const PI_PACKAGE_NAME = "@mariozechner/pi-coding-agent";
export const PI_PACKAGE_VERSION = "0.65.2";

export interface PiRuntimeLayout {
  runtimeDir: string;
  manifestPath: string;
  entryPointPath: string;
  localBinaryPath: string;
  wrapperPath: string;
}

export interface ShellResult {
  exitCode: number;
  output: string;
}

export type ShellRunner = (command: string, cwd: string, timeoutMs?: number) => Promise<ShellResult>;

export function getPiRuntimeLayout(rootDir: string, runtimeDir = join(rootDir, "vendor", "pi-runtime")): PiRuntimeLayout {
  return {
    runtimeDir,
    manifestPath: join(runtimeDir, "package.json"),
    entryPointPath: join(runtimeDir, "node_modules", "@mariozechner", "pi-coding-agent", "dist", "cli.js"),
    localBinaryPath: join(runtimeDir, "node_modules", ".bin", "pi"),
    wrapperPath: join(rootDir, "vendor", "bin", "pi")
  };
}

export async function ensurePiRuntime(
  rootDir: string,
  runShell: ShellRunner = defaultShellRunner,
  runtimeDir = join(rootDir, "vendor", "pi-runtime")
): Promise<string> {
  const layout = getPiRuntimeLayout(rootDir, runtimeDir);
  mkdirSync(join(rootDir, "vendor", "bin"), { recursive: true });
  mkdirSync(layout.runtimeDir, { recursive: true });

  const manifest = renderPiRuntimeManifest();
  if (readIfExists(layout.manifestPath) !== manifest) {
    writeFileSync(layout.manifestPath, manifest, "utf8");
  }

  const wrapper = renderPiWrapper(layout.entryPointPath);
  if (readIfExists(layout.wrapperPath) !== wrapper) {
    writeFileSync(layout.wrapperPath, wrapper, "utf8");
    chmodSync(layout.wrapperPath, 0o755);
  }

  const installRequired = !hasPinnedManifest(layout.manifestPath)
    || !existsSync(layout.localBinaryPath)
    || !existsSync(layout.entryPointPath);

  if (installRequired) {
    const result = await runShell("npm install --no-fund --no-audit", layout.runtimeDir, 900_000);
    if (result.exitCode !== 0) {
      throw new Error(`Failed to install Pi runtime: ${result.output}`);
    }
  }

  if (!existsSync(layout.entryPointPath)) {
    throw new Error(`Pi runtime entrypoint is missing at ${layout.entryPointPath}`);
  }

  if (!existsSync(layout.localBinaryPath)) {
    throw new Error(`Pi runtime binary is missing at ${layout.localBinaryPath}`);
  }

  return layout.wrapperPath;
}

function renderPiRuntimeManifest(): string {
  return `${JSON.stringify({
    name: "agentic-pi-runtime",
    private: true,
    dependencies: {
      [PI_PACKAGE_NAME]: PI_PACKAGE_VERSION
    }
  }, null, 2)}\n`;
}

function renderPiWrapper(entryPointPath: string): string {
  const escapedEntryPoint = escapeForDoubleQuotes(entryPointPath);
  return `#!/bin/zsh
set -euo pipefail

ENTRYPOINT="${escapedEntryPoint}"

if [ ! -f "$ENTRYPOINT" ]; then
  echo "Pi runtime is not installed. Run 'bun run deps:bootstrap'." >&2
  exit 1
fi

exec node "$ENTRYPOINT" "$@"
`;
}

function hasPinnedManifest(manifestPath: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      dependencies?: Record<string, string>;
    };
    return manifest.dependencies?.[PI_PACKAGE_NAME] === PI_PACKAGE_VERSION;
  } catch {
    return false;
  }
}

function readIfExists(filePath: string): string | null {
  if (!existsSync(filePath)) {
    return null;
  }
  return readFileSync(filePath, "utf8");
}

function escapeForDoubleQuotes(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"");
}

async function defaultShellRunner(command: string, cwd: string, timeoutMs = 900_000): Promise<ShellResult> {
  try {
    const { stdout, stderr } = await execFileAsync("/bin/zsh", ["-lc", command], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024
    });
    return { exitCode: 0, output: `${stdout}${stderr}`.trim() };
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
