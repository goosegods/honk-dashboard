import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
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
app.route("/", createApp({ sessionSecret, honkzeroUrl: process.env.HONKZERO_URL ?? "https://honkzero.com" }));
if (existsSync("dist/index.html")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`Honk dashboard API on http://localhost:${port}`));
