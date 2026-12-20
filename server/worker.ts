import { upgradeWebSocket } from "hono/cloudflare-workers";
import { protocol, type CableSocket, type Live } from "./live";
import { createApp } from "./app";

type Env = {
  SESSION_SECRET: string;
  HONKZERO_URL?: string;
};

const live: Live = {
  upgrade: upgradeWebSocket,
  async connect(url, headers) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { ...headers, Upgrade: "websocket", "Sec-WebSocket-Protocol": protocol },
    }) as Response & { webSocket?: CableSocket };
    if (!response.webSocket) throw new Error("WebSocket upgrade refused");
    return response.webSocket;
  },
};

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env) {
    app ??= createApp({ live, sessionSecret: env.SESSION_SECRET, honkzeroUrl: env.HONKZERO_URL ?? "https://honkzero.com" });
    return app.fetch(request);
  },
};
