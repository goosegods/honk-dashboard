import { afterEach, expect, it, vi } from "vitest";
import type { WSEvents, WSContext } from "hono/ws";
import { checksHeader, type Live } from "../server/live";
import { origin, setup, signIn } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const id = "run123456789";
const endpoint = `${origin}/auth/live/run/${id}`;
const identifier = JSON.stringify({ channel: "RunProgressChannel" });

function simulation() {
  const socket = Object.assign(new EventTarget(), {
    send: vi.fn(),
    close: vi.fn(),
    accept: vi.fn(),
  });
  const client = { send: vi.fn(), close: vi.fn() };
  const emit = (frame: unknown) => socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  const connect = vi.fn(async () => socket);
  let events: WSEvents;
  const live: Live = {
    connect: connect as unknown as Live["connect"],
    upgrade: ((_c: unknown, handlers: WSEvents) => {
      events = handlers;
      return Promise.resolve(new Response());
    }) as Live["upgrade"],
  };
  const send = (data: string) => events.onMessage?.(new MessageEvent("message", { data }), client as unknown as WSContext);
  return { live, connect, emit, send, socket, client };
}

it("binds a Work run to the same-origin encrypted session and sends only matching invalidations", async () => {
  const { live, connect, emit, send, socket, client } = simulation();
  const { app } = setup({ live });
  const { cookie } = await signIn(app);
  await app.request(endpoint, { headers: { cookie, origin, upgrade: "websocket" } });
  send("start");
  await vi.waitFor(() => expect(socket.accept).toHaveBeenCalledOnce());
  expect(connect).toHaveBeenCalledWith(
    new URL(`https://honkzero.test/cable?work_run_id=${id}`),
    { Authorization: "Bearer access-1", Origin: "https://honkzero.test" },
  );
  emit({ type: "welcome" });
  expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ command: "subscribe", identifier }));
  emit({ identifier, message: { run_id: id } });
  emit({ type: "confirm_subscription", identifier });
  emit({ identifier, message: { run_id: "unrelated123" } });
  emit({ identifier, message: { run_id: id, secret: "private" } });
  expect(client.send.mock.calls).toEqual([["ready"], ["changed"]]);

  emit({ type: "disconnect", reason: "unauthorized" });
  emit({ identifier, message: { run_id: id } });
  expect(client.close).toHaveBeenCalledWith(4003);
  expect(socket.close).toHaveBeenCalledOnce();
  expect(client.send).toHaveBeenCalledTimes(2);
});

it("refuses cross-site upgrades, unsigned visitors and browser-selected upstream channels", async () => {
  const { live, connect } = simulation();
  const { app } = setup({ live });
  const { cookie } = await signIn(app);
  const headers = { origin, cookie, upgrade: "websocket" };
  expect((await app.request(endpoint, { headers: { ...headers, origin: "https://evil.test" } })).status).toBe(403);
  expect((await app.request(endpoint, { headers: { ...headers, cookie: "" } })).status).toBe(401);
  expect((await app.request(endpoint + "?run_id=other", { headers })).status).toBe(400);
  expect((await app.request(endpoint.replace("/run/", "/checks/"), { headers })).status).toBe(400);
  expect(connect).not.toHaveBeenCalled();
});

const pending = () => Response.json({ code: "repository_verification_unavailable" }, {
  status: 503, headers: { [checksHeader]: "opaque" },
});

it("checks an exact access ticket after confirmation and retries a GET at most once", async () => {
  const { live, connect, emit, socket } = simulation();
  const { app, calls } = setup({ live, extra: pending });
  const { cookie } = await signIn(app);
  const read = app.request(`${origin}/api/workspaces`, { headers: { cookie } });
  await vi.waitFor(() => expect(socket.accept).toHaveBeenCalledOnce());
  expect(connect).toHaveBeenCalledWith(
    new URL("https://honkzero.test/cable?repository_checks=1"),
    { Authorization: "Bearer access-1", Origin: "https://honkzero.test", [checksHeader]: "opaque" },
  );
  const identifier = JSON.stringify({ channel: "RepositoryAccessChannel" });
  emit({ type: "welcome" });
  emit({ type: "confirm_subscription", identifier });
  expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ command: "message", identifier, data: '{"action":"check"}' }));
  emit({ identifier, message: { ready: false } });
  expect(calls.filter(({ url }) => url.pathname.endsWith("/workspaces"))).toHaveLength(1);
  emit({ identifier, message: { ready: true } });
  const response = await read;
  expect(response.status).toBe(503);
  expect(response.headers.has(checksHeader)).toBe(false);
  expect(calls.filter(({ url }) => url.pathname.endsWith("/workspaces"))).toHaveLength(2);
  expect(socket.close).toHaveBeenCalledOnce();
});

it("never subscribes or replays a write when a check is pending", async () => {
  const { live, connect } = simulation();
  const { app, calls } = setup({ live, extra: pending });
  const { cookie } = await signIn(app);
  const response = await app.request(`${origin}/api/runs/${id}/stop`, { method: "POST", headers: { cookie, origin } });
  expect(response.status).toBe(503);
  expect(calls.filter(({ url }) => url.pathname.endsWith("/stop"))).toHaveLength(1);
  expect(connect).not.toHaveBeenCalled();
});
