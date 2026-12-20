let renewal: Promise<boolean> | undefined;

function renewSession() {
  renewal ??= fetch("/auth/session")
    .then(async (response) => response.ok && (await response.json()).signed_in === true)
    .finally(() => { renewal = undefined; });
  return renewal;
}

// One read in flight and at most one trailing read. A denial invalidates even
// a late HTTP success that arrived before the server noticed the revocation.
export function liveRead<T>(
  topics: string[],
  read: (signal: AbortSignal) => Promise<T>,
  update: (value: T) => void,
  fail: (error: unknown) => void,
  clear: () => void,
  skip?: (hint: string) => boolean,
) {
  let request: AbortController | undefined;
  let queued = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    if (stopped) return;
    if (request) {
      queued = true;
      return;
    }
    if (timer) return;
    timer = setTimeout(async () => {
      timer = undefined;
      const controller = new AbortController();
      request = controller;
      try {
        const result = await read(controller.signal);
        if (!controller.signal.aborted) update(result);
      } catch (error) {
        if (!controller.signal.aborted) fail(error);
      } finally {
        if (request === controller) {
          request = undefined;
          if (queued) {
            queued = false;
            refresh();
          }
        }
      }
    }, 100);
  };

  const pending = new Set(topics);
  let fallback: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    fallback = undefined;
    refresh();
  }, 2500);
  const close = topics.map((topic) => follow(topic, (hint) => {
    if (hint === "denied") {
      clearTimeout(timer);
      timer = undefined;
      request?.abort();
      request = undefined;
      queued = false;
      clear();
    }
    const starting = !!fallback;
    if (fallback) {
      if (hint === "ready" || hint === "denied" || hint === "offline") pending.delete(topic);
      if (pending.size) return;
      clearTimeout(fallback);
      fallback = undefined;
    }
    if (!skip?.(hint) && (starting || hint !== "offline")) refresh();
  }));
  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(fallback);
      clearTimeout(timer);
      request?.abort();
      close.forEach((dispose) => dispose());
    },
  };
}

function follow(topic: string, notify: (hint: string) => void) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  let attempts = 0;
  let openedAt = 0;

  const retry = () => {
    if (stopped) return;
    if (attempts === 0) notify("offline");
    if (attempts < 3) timer = setTimeout(connect, 1000 * 2 ** attempts++);
  };
  const connect = () => {
    if (stopped) return;
    const url = new URL(`/auth/live/${topic}`, location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    try {
      socket = new WebSocket(url);
    } catch {
      return retry();
    }
    const current = socket;
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(() => current.close(), 15_000);
    };
    watchdog();
    current.onopen = () => { if (!stopped) current.send("start"); };
    current.onmessage = ({ data }) => {
      if (stopped || typeof data !== "string") return;
      watchdog();
      if (data === "ready") openedAt = Date.now();
      if (data !== "ping") notify(data);
    };
    current.onclose = async ({ code }) => {
      clearTimeout(timer);
      if (stopped) return;
      if (code === 4003) return notify("denied");
      if (code === 4001) {
        const renewed = await renewSession().catch(() => false);
        if (stopped) return;
        if (!renewed) return notify("denied");
        if (attempts < 3) {
          attempts++;
          connect();
          return;
        }
      }
      if (openedAt && Date.now() - openedAt > 30_000) attempts = 0;
      openedAt = 0;
      retry();
    };
  };
  queueMicrotask(connect);
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}

// A hidden or cached tab must re-read its directory with the current cookie
// before showing private data again. Do not retain sockets in the page cache.
export function watchVisibility(reload: () => void) {
  function restored(event: PageTransitionEvent) {
    if (event.persisted) reload();
  }
  document.addEventListener("visibilitychange", reload);
  window.addEventListener("online", reload);
  window.addEventListener("pageshow", restored);
  return () => {
    document.removeEventListener("visibilitychange", reload);
    window.removeEventListener("online", reload);
    window.removeEventListener("pageshow", restored);
  };
}
