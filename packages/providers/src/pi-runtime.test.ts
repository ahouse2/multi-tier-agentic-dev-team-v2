import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  ensurePiRuntime,
  getPiRuntimeLayout,
  PI_PACKAGE_NAME,
  PI_PACKAGE_VERSION
} from "./pi-runtime";

describe("ensurePiRuntime", () => {
  test("supports installing the runtime into a custom cache directory", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "agentic-pi-runtime-root-"));
    const cacheDir = mkdtempSync(join(tmpdir(), "agentic-pi-runtime-cache-"));

    const wrapperPath = await ensurePiRuntime(rootDir, async (command, cwd) => {
      const layout = getPiRuntimeLayout(rootDir, cacheDir);
      expect(cwd).toBe(layout.runtimeDir);
      mkdirSync(join(layout.runtimeDir, "node_modules", ".bin"), { recursive: true });
      mkdirSync(join(layout.runtimeDir, "node_modules", "@mariozechner", "pi-coding-agent", "dist"), { recursive: true });
      writeFileSync(layout.localBinaryPath, "#!/bin/sh\nexit 0\n", "utf8");
      chmodSync(layout.localBinaryPath, 0o755);
      writeFileSync(layout.entryPointPath, "console.log('pi');\n", "utf8");
      return { exitCode: 0, output: command };
    }, cacheDir);

    const wrapper = readFileSync(wrapperPath, "utf8");
    expect(wrapper).toContain(cacheDir);
  });

  test("writes a pinned local runtime and wrapper when missing", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "agentic-pi-runtime-"));
    const installCalls: Array<{ command: string; cwd: string }> = [];

    const wrapperPath = await ensurePiRuntime(rootDir, async (command, cwd) => {
      installCalls.push({ command, cwd });
      const layout = getPiRuntimeLayout(rootDir);
      mkdirSync(join(layout.runtimeDir, "node_modules", ".bin"), { recursive: true });
      mkdirSync(join(layout.runtimeDir, "node_modules", "@mariozechner", "pi-coding-agent", "dist"), { recursive: true });
      writeFileSync(layout.localBinaryPath, "#!/bin/sh\nexit 0\n", "utf8");
      chmodSync(layout.localBinaryPath, 0o755);
      writeFileSync(layout.entryPointPath, "console.log('pi');\n", "utf8");
      return { exitCode: 0, output: "installed" };
    });

    const layout = getPiRuntimeLayout(rootDir);
    const manifest = JSON.parse(readFileSync(layout.manifestPath, "utf8")) as {
      dependencies: Record<string, string>;
    };
    const wrapper = readFileSync(layout.wrapperPath, "utf8");

    expect(wrapperPath).toBe(layout.wrapperPath);
    expect(manifest.dependencies[PI_PACKAGE_NAME]).toBe(PI_PACKAGE_VERSION);
    expect(installCalls).toHaveLength(1);
    expect(installCalls[0]?.cwd).toBe(layout.runtimeDir);
    expect(installCalls[0]?.command).toContain("npm install");
    expect(wrapper).toContain("node_modules/@mariozechner/pi-coding-agent/dist/cli.js");
    expect(wrapper).not.toContain("bunx");
  });

  test("skips install when the pinned runtime is already present", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "agentic-pi-runtime-"));
    const layout = getPiRuntimeLayout(rootDir);

    mkdirSync(join(layout.runtimeDir, "node_modules", ".bin"), { recursive: true });
    mkdirSync(join(layout.runtimeDir, "node_modules", "@mariozechner", "pi-coding-agent", "dist"), { recursive: true });
    writeFileSync(layout.manifestPath, JSON.stringify({
      name: "agentic-pi-runtime",
      private: true,
      dependencies: {
        [PI_PACKAGE_NAME]: PI_PACKAGE_VERSION
      }
    }, null, 2), "utf8");
    writeFileSync(layout.localBinaryPath, "#!/bin/sh\nexit 0\n", "utf8");
    chmodSync(layout.localBinaryPath, 0o755);
    writeFileSync(layout.entryPointPath, "console.log('pi');\n", "utf8");

    const wrapperPath = await ensurePiRuntime(rootDir, async () => {
      throw new Error("install should not be called");
    });

    expect(wrapperPath).toBe(layout.wrapperPath);
    expect(existsSync(layout.wrapperPath)).toBe(true);
  });
});
