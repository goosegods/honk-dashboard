import type { UpgradeWebSocket, WSEvents } from "hono/ws";
import type { Tokens } from "./session";

export interface CableSocket {
  send(data: string): void;
  close(): void;
  addEventListener(type: "message", handler: (event: { data: unknown }) => void): void;
  addEventListener(type: "close" | "error", handler: () => void): void;
  accept?(): void;
}

export type Live = {
  upgrade: UpgradeWebSocket;
  connect: (url: URL, headers: Record<string, string>) => Promise<CableSocket>;
};

const channels = {
  run: ["work_run_id", "RunProgressChannel"],
  team: ["team_id", "FeatureChangesChannel"],
  personal: ["workspace_id", "FeatureChangesChannel"],
  events: ["workspace", "WorkspaceEventsChannel"],
  checks: ["repository_checks", "RepositoryAccessChannel"],
} as const;

export function validTopic(kind: string, id: string): kind is Exclude<keyof typeof channels, "checks"> {
  return kind !== "checks" && Object.hasOwn(channels, kind) && /^[a-z0-9]{12}$/.test(id);
}

export const protocol = "actioncable-v1-json";
export const checksHeader = "X-Honkzero-Repository-Checks";

// Send only invalidations downstream. Never forward a browser command or a Rails payload.
function subscribe(
  connect: Live["connect"], base: string, tokens: Tokens, kind: keyof typeof channels, id: string,
  notify: (message: string) => void, end: (code: number) => void,
) {
  const [param, channel] = channels[kind];
  const identifier = JSON.stringify({ channel });
  const url = new URL("/cable", base);
  url.searchParams.set(param, kind === "checks" ? "1" : id);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${tokens.access_token}`, Origin: url.origin,
  };
  if (kind === "checks") headers[checksHeader] = id;

  let socket: CableSocket | undefined;
  let closed = false;
  let confirmed = false;
  const close = (code?: number) => {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    socket?.close();
    if (code) end(code);
  };
  // Cookie rotation must happen over HTTP, before reconnecting with the new session.
  const deadline = setTimeout(() => close(4001), Math.max(0, tokens.expires_at - Date.now() - 29_000));
  void connect(url, headers).then((upstream) => {
    socket = upstream;
    upstream.addEventListener("close", () => close(4000));
    upstream.addEventListener("error", () => close(4000));
    upstream.addEventListener("message", ({ data }) => {
      if (closed || typeof data !== "string") return;
      try {
        const frame = JSON.parse(data);
        if (frame.type === "welcome") {
          upstream.send(JSON.stringify({ command: "subscribe", identifier }));
        } else if (frame.type === "disconnect") {
          close(frame.reason === "unauthorized" || frame.reconnect === false ? 4003 : 4000);
        } else if (frame.type === "ping") {
          if (confirmed) notify("ping");
        } else if (frame.identifier === identifier) {
          if (frame.type === "reject_subscription") return close(4003);
          if (frame.type === "confirm_subscription") {
            confirmed = true;
            if (kind === "checks") {
              upstream.send(JSON.stringify({ command: "message", identifier, data: JSON.stringify({ action: "check" }) }));
            } else notify("ready");
          } else if (confirmed && frame.message) {
            const message = frame.message;
            if (kind === "checks") {
              if (message.ready === true) notify("ready");
            } else if (kind === "run") {
              if (message.run_id === id) notify("changed");
            } else if (kind === "events") {
              if (message.workspace_id === id && message.run_id) notify("changed");
            } else if (typeof message.feature_id === "string" && /^[a-z0-9]{12}$/.test(message.feature_id)) {
              notify(message.list_changed ? "changed" : `feature:${message.feature_id}`);
            }
          }
        }
      } catch {
        close(4000);
      }
    });
    upstream.accept?.();
    if (closed) upstream.close();
  }).catch(() => close(4000));
  return () => close();
}

export function relay(
  live: Live, base: string, tokens: Tokens, kind: Exclude<keyof typeof channels, "checks">, id: string,
): WSEvents {
  let stop: (() => void) | undefined;
  return {
    onMessage({ data }, client) {
      if (data !== "start" || stop) return client.close(4003);
      stop = subscribe(live.connect, base, tokens, kind, id, (message) => client.send(message), (code) => client.close(code));
    },
    onClose: () => stop?.(),
    onError: () => stop?.(),
  };
}

export function waitForChecks(live: Live, base: string, tokens: Tokens, ticket: string, signal: AbortSignal) {
  if (signal.aborted) return false;
  return new Promise<boolean>((resolve) => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      stop();
      resolve(ready);
    };
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 15_000);
    const stop = subscribe(live.connect, base, tokens, "checks", ticket, (message) => {
      if (message === "ready") finish(true);
    }, cancel);
    signal.addEventListener("abort", cancel, { once: true });
  });
}
