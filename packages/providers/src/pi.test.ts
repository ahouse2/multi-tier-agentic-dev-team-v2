import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PiProvider } from "./pi";

describe("PiProvider", () => {
  test("health uses the real cli and chat builds a non-interactive prompt", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-pi-"));
    const binary = join(root, "pi");
    const output = join(root, "args.txt");
    writeFileSync(
      binary,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "pi 0.65.2"
  exit 0
fi
printf '%s\\n' "$@" > "${output}"
echo '{"content":"pi-ok"}'
`
    );
    chmodSync(binary, 0o755);

    const provider = new PiProvider({
      binaryPath: binary,
      provider: "openrouter",
      model: "openrouter/free",
      sessionDir: ".agentic/pi-sessions"
    });

    const health = await provider.health();
    const chat = await provider.chat([{ role: "user", content: "hello" }]);

    expect(health.status).toBe("ready");
    expect(chat.content).toBe("pi-ok");
  });

  test("retries transient upstream failures before failing the run", async () => {
    const root = mkdtempSync(join(tmpdir(), "agentic-pi-retry-"));
    const binary = join(root, "pi");
    const attemptsPath = join(root, "attempts.txt");
    writeFileSync(
      binary,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "pi 0.65.2"
  exit 0
fi
attempts=0
if [ -f "${attemptsPath}" ]; then
  attempts=$(cat "${attemptsPath}")
fi
attempts=$((attempts + 1))
printf '%s' "$attempts" > "${attemptsPath}"
if [ "$attempts" -lt 2 ]; then
  echo '429 Provider returned error' 1>&2
  exit 1
fi
echo '{"content":"pi-ok-after-retry"}'
`
    );
    chmodSync(binary, 0o755);

    const provider = new PiProvider({
      binaryPath: binary,
      provider: "openrouter",
      model: "openrouter/openai/gpt-oss-20b:free",
      timeoutMs: 1_000
    });

    const chat = await provider.chat([{ role: "user", content: "hello" }]);

    expect(chat.content).toBe("pi-ok-after-retry");
    expect(readFileSync(attemptsPath, "utf8")).toBe("2");
  });
});
