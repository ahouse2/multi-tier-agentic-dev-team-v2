import type { ToolCallerScope, ToolDefinition } from "../../core/src/contracts";

type ToolHandler = (input: Record<string, unknown>) => Promise<unknown> | unknown;

export class ToolRegistry {
  private readonly definitions = new Map<string, ToolDefinition>();
  private readonly handlers = new Map<string, ToolHandler>();

  public constructor(definitions: ToolDefinition[]) {
    for (const definition of definitions) {
      this.definitions.set(definition.id, definition);
    }
  }

  public listAuthorizedTools(scope: ToolCallerScope): ToolDefinition[] {
    return [...this.definitions.values()].filter(
      (definition) => definition.enabled && definition.callerScopes.includes(scope)
    );
  }

  public registerHandler(toolId: string, handler: ToolHandler): void {
    if (!this.definitions.has(toolId)) {
      throw new Error(`Cannot register handler for unknown tool: ${toolId}`);
    }

    this.handlers.set(toolId, handler);
  }

  public async invoke(
    scope: ToolCallerScope,
    toolId: string,
    input: Record<string, unknown>
  ): Promise<unknown> {
    const definition = this.definitions.get(toolId);
    if (!definition || !definition.enabled) {
      throw new Error(`Tool ${toolId} is unavailable`);
    }

    if (!definition.callerScopes.includes(scope)) {
      throw new Error(`Caller scope ${scope} is not authorized to invoke ${toolId}`);
    }

    const handler = this.handlers.get(toolId);
    if (!handler) {
      throw new Error(`No handler registered for ${toolId}`);
    }

    return handler(input);
  }
}
