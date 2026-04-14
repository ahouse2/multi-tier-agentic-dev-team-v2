import { describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import { OllamaProvider } from "./ollama";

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

describe("OllamaProvider", () => {
  test("health and chat use Ollama endpoints", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/api/tags" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "llama3:latest" }] }));
        return;
      }

      if (req.url === "/api/chat" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          const payload = JSON.parse(body) as { model: string; messages: Array<{ content: string }> };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: { content: `echo:${payload.messages[0]?.content}` } }));
        });
        return;
      }

      res.writeHead(404).end();
    });

    const port = await listen(server);
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}`, chatModel: "llama3:latest" });

    const health = await provider.health();
    const chat = await provider.chat([{ role: "user", content: "hello" }]);

    expect(health.status).toBe("ready");
    expect(chat.content).toBe("echo:hello");
    server.close();
  });
});
