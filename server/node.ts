import { existsSync } from "node:fs";
import { WebSocket, WebSocketServer } from "ws";
import { protocol } from "./live";
import { serve, upgradeWebSocket } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app";
import { randomToken } from "./session";

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  sessionSecret = randomToken();
  console.warn("SESSION_SECRET is not set. Sign-ins end when this server restarts.");
}

const app = new Hono();
app.route("/", createApp({
  live: {
    upgrade: upgradeWebSocket,
    async connect(url, headers) {
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      return new WebSocket(url, protocol, { headers, handshakeTimeout: 10_000, maxPayload: 128_000 });
    },
  },
  sessionSecret, honkzeroUrl: process.env.HONKZERO_URL ?? "https://honkzero.com",
}));
if (existsSync("dist/index.html")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 8787);
const server = new WebSocketServer({ noServer: true, maxPayload: 128 });
serve({ fetch: app.fetch, port, websocket: { server } }, () => console.log(`Honk dashboard API on http://localhost:${port}`));
