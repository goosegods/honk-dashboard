import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveRead, watchVisibility } from "../src/lib/live";

class Socket {
  constructor(public url: URL) { sockets.push(this); }
  send = vi.fn();
  close = vi.fn();
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  hint(data: string) { this.onmessage?.({ data }); }
}
function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => { resolve = done; });
  return { promise, resolve };
}

const sockets: Socket[] = [];
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "https://dashboard.test" });
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => {
  sockets.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reads after confirmations, ignores pings and collapses bursts into one trailing read", async () => {
  const first = deferred();
  const read = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue("next");
  const subscription = liveRead(["team/abc", "events/abc"], read, vi.fn(), vi.fn(), vi.fn());
  await tick();
  expect(sockets[0]!.url.href).toBe("wss://dashboard.test/auth/live/team/abc");
  sockets[0]!.hint("ready");
  await tick(200);
  expect(read).not.toHaveBeenCalled();
  sockets[1]!.hint("ready");
  await tick(200);
  sockets[0]!.hint("changed");
  sockets[0]!.hint("changed");
  await tick(200);
  expect(read).toHaveBeenCalledOnce();
  first.resolve("original");
  await tick(200);
  for (let n = 0; n < 8; n++) {
    sockets[0]!.hint("ping");
    sockets[1]!.hint("ping");
    await tick(5000);
  }
  expect(read).toHaveBeenCalledTimes(2);
  subscription.stop();
  expect(sockets[0]!.close).toHaveBeenCalledOnce();
});

it("discards a late response after revocation and ends the subscription", async () => {
  const result = deferred();
  const update = vi.fn();
  const clear = vi.fn();
  const read = vi.fn<(signal: AbortSignal) => Promise<string>>(() => result.promise);
  const subscription = liveRead(["run/abc"], read, update, vi.fn(), clear, (hint) => hint === "denied");
  await tick();
  sockets[0]!.hint("ready");
  await tick(200);
  sockets[0]!.onclose?.({ code: 4003 });
  expect(read.mock.calls[0]![0].aborted).toBe(true);
  result.resolve("private data");
  await tick(60_000);
  expect(clear).toHaveBeenCalledOnce();
  expect(update).not.toHaveBeenCalled();
  expect(sockets).toHaveLength(1);
  subscription.stop();
});

it("catches up once after reconnect and aborts unfinished reads on navigation", async () => {
  const read = vi.fn<(signal: AbortSignal) => Promise<string>>(async () => "ok");
  const subscription = liveRead(["run/abc"], read, vi.fn(), vi.fn(), vi.fn());
  await tick();
  sockets[0]!.hint("ready");
  await tick(200);
  sockets[0]!.onclose?.({ code: 1006 });
  await tick(1100);
  expect(sockets).toHaveLength(2);
  expect(read).toHaveBeenCalledOnce();
  read.mockClear().mockImplementationOnce(() => new Promise(() => {}));
  sockets[1]!.hint("ready");
  await tick(200);
  expect(read).toHaveBeenCalledOnce();
  subscription.stop();
  expect(read.mock.calls[0]![0].aborted).toBe(true);
  expect(sockets[1]!.close).toHaveBeenCalledOnce();
});

it("falls back to a single read and stops reconnecting after three failed retries", async () => {
  const read = vi.fn();
  const subscription = liveRead(["run/abc"], read, vi.fn(), vi.fn(), vi.fn());
  await tick();
  for (const delay of [1000, 2000, 4000, 60_000]) {
    sockets.at(-1)!.onclose?.({ code: 1006 });
    await tick(delay);
  }
  expect(sockets).toHaveLength(4);
  expect(read).toHaveBeenCalledOnce();
  subscription.stop();
});

it("drops listeners after navigation and reloads a restored or online tab", () => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  const reload = vi.fn();
  const stop = watchVisibility(reload);
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  stop();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(reload).toHaveBeenCalledTimes(3);
});
