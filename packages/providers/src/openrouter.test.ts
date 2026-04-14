import { describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import { OpenRouterProvider } from "./openrouter";

function listen(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (typeof address === "object" && address) {
        resolve(address.port);
      }
    });
  });
}

describe("OpenRouterProvider", () => {
  test("health and chat use OpenRouter endpoints", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/models" && req.method === "GET") {
        if (!String(req.headers.authorization ?? "").startsWith("Bearer ")) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "openrouter/free" }] }));
        return;
      }

      if (req.url === "/chat/completions" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "router-ok" } }] }));
        return;
      }

      res.writeHead(404).end();
    });

    const port = await listen(server);
    process.env.OPENROUTER_API_KEY = "test-key";
    const provider = new OpenRouterProvider({
      baseUrl: `http://127.0.0.1:${port}`,
      model: "openrouter/free"
    });

    const health = await provider.health();
    const chat = await provider.chat([{ role: "user", content: "hello" }]);

    expect(health.status).toBe("ready");
    expect(chat.content).toBe("router-ok");
    server.close();
  });

  test("health is disabled without an api key", async () => {
    const previous = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;

    const provider = new OpenRouterProvider({ baseUrl: "http://127.0.0.1:1" });
    const health = await provider.health();

    expect(health.status).toBe("disabled");
    if (previous) {
      process.env.OPENROUTER_API_KEY = previous;
    }
  });
});
