import { afterEach, describe, expect, it, vi } from "vitest";
import { origin, setup, signIn } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("API proxy", () => {
  it("answers 401 when nobody is signed in", async () => {
    const { app, calls } = setup();
    const response = await app.request(`${origin}/api/workspaces`);

    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("forwards the request to Honkzero with the access token the browser never sees", async () => {
    const { app, calls } = setup({
      extra: (url) => (url.pathname === "/api/v1/workspaces" ? Response.json({ data: [{ id: "p1" }] }) : undefined),
    });
    const { cookie } = await signIn(app);
    const response = await app.request(`${origin}/api/workspaces?before=abc`, { headers: { cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: "p1" }] });
    const forwarded = calls.at(-1);
    expect(forwarded?.url.toString()).toBe("https://honkzero.test/api/v1/workspaces?before=abc");
    expect(new Headers(forwarded?.init?.headers).get("authorization")).toBe("Bearer access-1");
    expect(cookie).not.toContain("access-1");
  });

  it("passes upstream errors through unchanged", async () => {
    const { app } = setup({
      extra: () => Response.json({ code: "not_found", message: "Not found." }, { status: 404 }),
    });
    const { cookie } = await signIn(app);
    const response = await app.request(`${origin}/api/workspaces/missing`, { headers: { cookie } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "not_found", message: "Not found." });
  });

  it("refreshes an expiring token before forwarding", async () => {
    const { app, calls } = setup({ expiresIn: 1 });
    const { cookie } = await signIn(app);
    const response = await app.request(`${origin}/api/workspaces`, { headers: { cookie } });

    const refresh = calls.filter((call) => call.url.pathname === "/oauth/token").at(-1);
    const form = new URLSearchParams(refresh?.init?.body as URLSearchParams);
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("resource")).toBe("https://honkzero.test/api/v1");
    expect(form.get("client_id")).toBe("client-1");
    expect(new Headers(calls.at(-1)?.init?.headers).get("authorization")).toBe("Bearer access-2");
    expect(response.headers.getSetCookie().some((line) => line.startsWith("hd_session="))).toBe(true);
  });

  it("shares one refresh between requests that carry the same expired token", async () => {
    const { app, calls } = setup({ expiresIn: 1 });
    const { cookie } = await signIn(app);
    const first = app.request(`${origin}/api/workspaces`, { headers: { cookie } });
    const second = app.request(`${origin}/api/workspaces`, { headers: { cookie } });
    const late = await Promise.all([first, second]).then(() => app.request(`${origin}/api/workspaces`, { headers: { cookie } }));

    expect(late.status).toBe(200);
    const refreshes = calls.filter(
      (call) => call.url.pathname === "/oauth/token" && new URLSearchParams(call.init?.body as URLSearchParams).get("grant_type") === "refresh_token",
    );
    expect(refreshes).toHaveLength(1);
  });

  it("refuses changes that come from another site", async () => {
    const { app, calls } = setup();
    const { cookie } = await signIn(app);
    const before = calls.length;
    const response = await app.request(`${origin}/api/runs/r1/stop`, {
      method: "POST",
      headers: { cookie, origin: "https://evil.test" },
    });

    expect(response.status).toBe(403);
    expect(calls).toHaveLength(before);
  });

  it("refuses paths that climb out of the API", async () => {
    const { app, calls } = setup();
    const { cookie } = await signIn(app);
    const before = calls.length;
    const response = await app.request(`${origin}/api/%2e%2e/oauth/token`, { headers: { cookie } });

    expect([400, 404]).toContain(response.status);
    expect(calls).toHaveLength(before);
  });

  it("clears the session when Honkzero rejects the token", async () => {
    const { app } = setup({ extra: () => Response.json({ code: "unauthorized", message: "No." }, { status: 401 }) });
    const { cookie } = await signIn(app);
    const response = await app.request(`${origin}/api/workspaces`, { headers: { cookie } });

    expect(response.status).toBe(401);
    expect(response.headers.getSetCookie().find((line) => line.startsWith("hd_session="))).toContain("Max-Age=0");
  });
});
