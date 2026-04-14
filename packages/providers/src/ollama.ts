import { requestJson, resolveUrl } from "./http";
import type { ChatMessage, ChatResult, ProviderHealth } from "./types";

export interface OllamaOptions {
  baseUrl?: string;
  chatModel?: string;
  timeoutMs?: number;
}

export interface OllamaTagList {
  models?: Array<{ name?: string }>;
}

export interface OllamaChatResponse {
  message?: { content?: string };
  response?: string;
}

export class OllamaProvider {
  constructor(private readonly options: OllamaOptions = {}) {}

  get baseUrl(): string {
    return this.options.baseUrl ?? "http://127.0.0.1:11434";
  }

  get chatModel(): string {
    return this.options.chatModel ?? "llama3:latest";
  }

  async health(): Promise<ProviderHealth> {
    try {
      const data = await requestJson<OllamaTagList>(resolveUrl(this.baseUrl, "/api/tags"), {
        timeoutMs: this.options.timeoutMs
      });
      const modelCount = data.models?.length ?? 0;
      return {
        status: modelCount > 0 ? "ready" : "degraded",
        detail: modelCount > 0 ? `Ollama ready with ${modelCount} model(s)` : "Ollama responded but has no registered models",
        meta: { modelCount }
      };
    } catch (error) {
      return {
        status: "error",
        detail: error instanceof Error ? error.message : "Unknown Ollama error"
      };
    }
  }

  async listModels(): Promise<string[]> {
    const data = await requestJson<OllamaTagList>(resolveUrl(this.baseUrl, "/api/tags"), {
      timeoutMs: this.options.timeoutMs
    });
    return data.models?.map((model) => model.name).filter((name): name is string => Boolean(name)) ?? [];
  }

  async chat(messages: ChatMessage[], model = this.chatModel): Promise<ChatResult> {
    const data = await requestJson<OllamaChatResponse>(resolveUrl(this.baseUrl, "/api/chat"), {
      method: "POST",
      timeoutMs: this.options.timeoutMs,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream: false
      })
    });

    const content = data.message?.content ?? data.response ?? "";
    return { content, raw: data };
  }
}
