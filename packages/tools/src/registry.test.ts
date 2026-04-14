import { describe, expect, test } from "bun:test";
import { ToolRegistry } from "./registry";

describe("ToolRegistry", () => {
  test("lists authorized tools and invokes registered handlers with caller-scope enforcement", async () => {
    const registry = new ToolRegistry([
      {
        id: "knowledge.search",
        kind: "knowledge",
        description: "Search the vault",
        callerScopes: ["orchestrator", "lead", "specialist"],
        tags: ["knowledge", "obsidian"],
        timeoutMs: 5000,
        retryCount: 1,
        costClass: "free",
        enabled: true
      },
      {
        id: "bridge.mirofish",
        kind: "bridge",
        description: "Run MiroFish",
        callerScopes: ["orchestrator", "lead"],
        tags: ["bridge", "simulation"],
        timeoutMs: 15000,
        retryCount: 2,
        costClass: "free",
        enabled: true
      }
    ]);

    registry.registerHandler("knowledge.search", async ({ query }) => ({ hits: [query] }));

    const specialistTools = registry.listAuthorizedTools("specialist");
    const result = await registry.invoke("specialist", "knowledge.search", { query: "Atlas" });

    expect(specialistTools.map((tool) => tool.id)).toEqual(["knowledge.search"]);
    expect(result).toEqual({ hits: ["Atlas"] });
    await expect(registry.invoke("specialist", "bridge.mirofish", {})).rejects.toThrow("not authorized");
  });
});
