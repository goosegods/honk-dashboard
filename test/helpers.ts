import { vi } from "vitest";
import type { Live } from "../server/live";
import { createApp } from "../server/app";

export const origin = "http://localhost:8787";

const metadata = {
  issuer: "https://honkzero.test",
  authorization_endpoint: "https://honkzero.test/oauth/authorize",
  token_endpoint: "https://honkzero.test/oauth/token",
  registration_endpoint: "https://honkzero.test/oauth/registration",
};

type Handler = (url: URL, init?: RequestInit) => Response | undefined;

export function setup(options: { expiresIn?: number; extra?: Handler; live?: Live } = {}) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ url, init });
    if (url.pathname === "/.well-known/oauth-authorization-server") return Response.json(metadata);
    if (url.pathname === "/oauth/registration") return Response.json({ client_id: "client-1" });
    if (url.pathname === "/oauth/token") {
      const form = new URLSearchParams(init?.body as URLSearchParams);
      const refreshed = form.get("grant_type") === "refresh_token";
      return Response.json({
        access_token: refreshed ? "access-2" : "access-1",
        refresh_token: "refresh-1",
        expires_in: refreshed ? 3600 : (options.expiresIn ?? 3600),
      });
    }
    return options.extra?.(url, init) ?? Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  const app = createApp({ live: options.live, sessionSecret: "test-secret", honkzeroUrl: "https://honkzero.test" });
  return { app, calls };
}

function cookieHeader(response: Response) {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

export async function signIn(app: ReturnType<typeof createApp>) {
  const login = await app.request(`${origin}/auth/login`);
  const state = new URL(login.headers.get("location") as string).searchParams.get("state");
  const callback = await app.request(`${origin}/auth/callback?code=code-1&state=${state}`, {
    headers: { cookie: cookieHeader(login) },
  });
  return { login, callback, cookie: cookieHeader(callback) };
}
