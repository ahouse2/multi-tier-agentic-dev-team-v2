export type ProviderStatus = "ready" | "degraded" | "disabled" | "error";

export interface ProviderHealth {
  status: ProviderStatus;
  detail: string;
  meta?: Record<string, unknown>;
}

export interface HealthCheck {
  (): Promise<ProviderHealth>;
}

export interface HealthMap {
  ollama: HealthCheck;
  openrouter: HealthCheck;
  pi: HealthCheck;
  oasis: HealthCheck;
  mirofish: HealthCheck;
}

export interface HealthSummary {
  ready: number;
  degraded: number;
  disabled: number;
  error: number;
}

export interface ProviderHealthReport {
  checks: Record<string, ProviderHealth>;
  summary: HealthSummary;
  overall: ProviderStatus;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface ChatResult {
  content: string;
  raw: unknown;
}
