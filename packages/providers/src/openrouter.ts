import { requestJson, resolveUrl } from "./http";
import type { ChatMessage, ChatResult, ProviderHealth } from "./types";

export interface OpenRouterOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  referer?: string;
  title?: string;
}

export interface OpenRouterModelList {
  data?: Array<{ id?: string; name?: string }>;
}

export interface OpenRouterChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export class OpenRouterProvider {
  constructor(private readonly options: OpenRouterOptions = {}) {}

  get apiKey(): string | undefined {
    return this.options.apiKey ?? process.env.OPENROUTER_API_KEY;
  }

  get baseUrl(): string {
    return this.options.baseUrl ?? "https://openrouter.ai/api/v1";
  }

  get model(): string {
    return this.options.model ?? "openrouter/free";
  }

  async health(): Promise<ProviderHealth> {
    const apiKey = this.apiKey;
    if (!apiKey) {
      return { status: "disabled", detail: "OPENROUTER_API_KEY is not set" };
    }

    try {
      const data = await requestJson<OpenRouterModelList>(resolveUrl(this.baseUrl, "/models"), {
        timeoutMs: this.options.timeoutMs,
        headers: {
          Authorization: `Bearer ${apiKey}`
        }
      });
      const modelCount = data.data?.length ?? 0;
      return {
        status: modelCount > 0 ? "ready" : "degraded",
        detail: modelCount > 0 ? `OpenRouter ready with ${modelCount} model(s)` : "OpenRouter responded but returned no models",
        meta: { modelCount }
      };
    } catch (error) {
      if (error instanceof Error && /429|rate/i.test(error.message)) {
        return { status: "degraded", detail: error.message };
      }
      return {
        status: "error",
        detail: error instanceof Error ? error.message : "Unknown OpenRouter error"
      };
    }
  }

  async chat(messages: ChatMessage[], model = this.model): Promise<ChatResult> {
    const apiKey = this.apiKey;
    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY is required");
    }

    const data = await requestJson<OpenRouterChatResponse>(resolveUrl(this.baseUrl, "/chat/completions"), {
      method: "POST",
      timeoutMs: this.options.timeoutMs,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(this.options.referer ? { "HTTP-Referer": this.options.referer } : {}),
        ...(this.options.title ? { "X-OpenRouter-Title": this.options.title } : {})
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false
      })
    });

    return {
      content: data.choices?.[0]?.message?.content ?? "",
      raw: data
    };
  }
}
