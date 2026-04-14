import { describe, expect, test } from "bun:test";
import { collectProviderHealth } from "./health";

describe("collectProviderHealth", () => {
  test("aggregates provider and bridge health statuses", async () => {
    const result = await collectProviderHealth({
      ollama: async () => ({ status: "ready", detail: "ok" }),
      openrouter: async () => ({ status: "degraded", detail: "rate-limited" }),
      pi: async () => ({ status: "ready", detail: "ok" }),
      oasis: async () => ({ status: "disabled", detail: "not configured" }),
      mirofish: async () => ({ status: "disabled", detail: "not configured" })
    });

    expect(result.summary.ready).toBe(2);
    expect(result.summary.degraded).toBe(1);
    expect(result.summary.disabled).toBe(2);
  });
});
