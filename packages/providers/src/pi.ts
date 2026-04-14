import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { ChatMessage, ChatResult, ProviderHealth } from "./types";

const execFileAsync = promisify(execFile);

export interface PiOptions {
  binaryPath?: string;
  provider?: string;
  model?: string;
  sessionDir?: string;
  thinking?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  tools?: string[];
}

export class PiProvider {
  constructor(private readonly options: PiOptions = {}) {}

  get binaryPath(): string {
    return this.options.binaryPath ?? "pi";
  }

  get provider(): string {
    return this.options.provider ?? "openrouter";
  }

  get model(): string {
    return this.options.model ?? "openrouter/openai/gpt-oss-20b:free";
  }

  async health(): Promise<ProviderHealth> {
    try {
      const { stdout } = await execFileAsync(this.binaryPath, ["--version"], {
        timeout: this.options.timeoutMs ?? 5_000
      });
      return {
        status: "ready",
        detail: stdout.trim() || "pi cli available"
      };
    } catch (error) {
      return {
        status: "error",
        detail: error instanceof Error ? error.message : "Unknown Pi CLI error"
      };
    }
  }

  async chat(messages: ChatMessage[], prompt?: string, attachments: string[] = []): Promise<ChatResult> {
    const input = prompt ?? messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join("\n");
    const args = [
      "--provider",
      this.provider,
      "--model",
      this.model,
      "--print",
      "--mode",
      "json"
    ];

    if (this.options.sessionDir) {
      args.push("--session-dir", this.options.sessionDir);
    }

    if (this.options.thinking) {
      args.push("--thinking", this.options.thinking);
    }

    if (this.options.tools && this.options.tools.length > 0) {
      args.push("--tools", this.options.tools.join(","));
    } else {
      args.push("--no-tools");
    }

    for (const attachment of attachments) {
      args.push(`@${attachment}`);
    }

    args.push(input);

    const maxRetries = this.options.maxRetries ?? 3;
    const retryDelayMs = this.options.retryDelayMs ?? 2_000;

    let stdout = "";
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < maxRetries; attempt += 1) {
      try {
        const result = await runPiCommand(this.binaryPath, args, this.options.timeoutMs ?? 180_000);
        stdout = result.stdout;
        lastError = null;
        break;
      } catch (error) {
        const details = formatPiError(error);
        lastError = new Error(details);
        if (attempt >= maxRetries - 1 || !isTransientPiError(details)) {
          throw lastError;
        }
        await Bun.sleep(retryDelayMs * (attempt + 1));
      }
    }

    if (lastError) {
      throw lastError;
    }

    const text = stdout.trim();
    const parsedLines = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter((value): value is Record<string, unknown> => value !== null);

    const terminalMessage = parsedLines.at(-1);
    if (terminalMessage && typeof terminalMessage.errorMessage === "string") {
      throw new Error(terminalMessage.errorMessage);
    }

    let fallbackText = text;
    const directContent = parsedLines.find(
      (entry) => typeof entry.content === "string"
    )?.content;
    if (typeof directContent === "string") {
      fallbackText = directContent;
    }
    if (parsedLines.length === 0) {
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        parsedLines.push(parsed);
        if (typeof parsed.content === "string") {
          fallbackText = parsed.content;
        }
      } catch {
        // Keep raw text fallback.
      }
    }

    const content = extractContent(parsedLines) ?? fallbackText;

    return { content, raw: parsedLines.length > 0 ? parsedLines : text };
  }
}

async function runPiCommand(binaryPath: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGTERM");
      reject(new Error(`Pi command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const failure = new Error(
        `${stdout}${stderr}`.trim()
        || `Pi command failed with code ${code ?? "unknown"}${signal ? ` (${signal})` : ""}`
      );
      reject(failure);
    });
  });
}

function formatPiError(error: unknown): string {
  if (error && typeof error === "object" && "stdout" in error && "stderr" in error) {
    const typed = error as { stdout?: string; stderr?: string };
    const details = `${typed.stdout ?? ""}${typed.stderr ?? ""}`.trim();
    return details || (error instanceof Error ? error.message : "Pi command failed");
  }

  return error instanceof Error ? error.message : "Pi command failed";
}

function isTransientPiError(message: string): boolean {
  const normalized = message.toLowerCase();
  return normalized.includes("429")
    || normalized.includes("rate-limit")
    || normalized.includes("rate limit")
    || normalized.includes("temporarily rate-limited")
    || normalized.includes("timed out")
    || normalized.includes("econnreset")
    || normalized.includes("socket hang up");
}

function extractContent(lines: Array<Record<string, unknown>>): string | null {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    const directMessage = line.message;
    if (isAssistantTextMessage(directMessage)) {
      return flattenAssistantContent(directMessage.content);
    }

    if (Array.isArray(line.messages)) {
      const assistant = [...line.messages].reverse().find(isAssistantTextMessage);
      if (assistant) {
        return flattenAssistantContent(assistant.content);
      }
    }
  }

  return null;
}

function isAssistantTextMessage(value: unknown): value is {
  role: string;
  content: Array<Record<string, unknown>>;
} {
  return typeof value === "object"
    && value !== null
    && "role" in value
    && (value as Record<string, unknown>).role === "assistant"
    && "content" in value
    && Array.isArray((value as Record<string, unknown>).content);
}

function flattenAssistantContent(content: Array<Record<string, unknown>>): string {
  return content
    .map((item) => (typeof item.text === "string" ? item.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}
