import { fileURLToPath } from "node:url";
import { loadWorkspaceConfig, RuntimeStore } from "../../../packages/core/src/index";
import { createApiHandler } from "./server";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

async function main(): Promise<void> {
  const workspace = await loadWorkspaceConfig({ cwd: REPO_ROOT });
  const store = new RuntimeStore(workspace.runtime.databasePath);
  store.initialize();

  const server = Bun.serve({
    hostname: workspace.runtime.api.host,
    port: workspace.runtime.api.port,
    fetch: createApiHandler({
      store,
      org: workspace.org
    })
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        host: server.hostname,
        port: server.port
      },
      null,
      2
    )
  );
}

void main();
