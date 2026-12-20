import { afterEach, describe, expect, it, vi } from "vitest";
import { origin, setup, signIn } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("sign-in", () => {
  it("registers the app and sends the person to Honkzero with a PKCE challenge", async () => {
    const { app, calls } = setup();
    const response = await app.request(`${origin}/auth/login`);
    const target = new URL(response.headers.get("location") as string);

    expect(response.status).toBe(302);
    expect(target.origin + target.pathname).toBe("https://honkzero.test/oauth/authorize");
    expect(target.searchParams.get("resource")).toBe("https://honkzero.test/api/v1");
    expect(target.searchParams.get("client_id")).toBe("client-1");
    expect(target.searchParams.get("redirect_uri")).toBe(`${origin}/auth/callback`);
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");
    expect(target.searchParams.get("code_challenge")).toBeTruthy();
    const registration = calls.find((call) => call.url.pathname === "/oauth/registration");
    expect(JSON.parse(registration?.init?.body as string).redirect_uris).toEqual([`${origin}/auth/callback`]);
  });

  it("exchanges the code with the verifier and keeps the tokens in an encrypted httpOnly cookie", async () => {
    const { app, calls } = setup();
    const { login, callback, cookie } = await signIn(app);

    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/");
    const exchange = calls.find((call) => call.url.pathname === "/oauth/token");
    const form = new URLSearchParams(exchange?.init?.body as URLSearchParams);
    expect(form.get("resource")).toBe("https://honkzero.test/api/v1");
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("code-1");
    const challenge = new URL(login.headers.get("location") as string).searchParams.get("code_challenge");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(form.get("code_verifier") as string));
    expect(btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")).toBe(challenge);

    const session = callback.headers.getSetCookie().find((line) => line.startsWith("hd_session="));
    expect(session).toContain("HttpOnly");
    expect(session).not.toContain("access-1");
    const status = await app.request(`${origin}/auth/session`, { headers: { cookie } });
    expect(await status.json()).toEqual({ signed_in: true, honkzero_url: "https://honkzero.test" });
  });

  it("refuses a callback whose state does not match", async () => {
    const { app, calls } = setup();
    const login = await app.request(`${origin}/auth/login`);
    const cookie = login.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const response = await app.request(`${origin}/auth/callback?code=code-1&state=wrong`, { headers: { cookie } });

    expect(response.headers.get("location")).toBe("/?signin=failed");
    expect(calls.some((call) => call.url.pathname === "/oauth/token")).toBe(false);
  });

  it("refuses a callback without a sign-in in progress", async () => {
    const { app } = setup();
    const response = await app.request(`${origin}/auth/callback?code=code-1&state=anything`);

    expect(response.headers.get("location")).toBe("/?signin=failed");
  });

  it("reports a denied sign-in without signing the person in", async () => {
    const { app } = setup();
    const login = await app.request(`${origin}/auth/login`);
    const state = new URL(login.headers.get("location") as string).searchParams.get("state");
    const cookie = login.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const response = await app.request(`${origin}/auth/callback?error=access_denied&state=${state}`, { headers: { cookie } });

    expect(response.headers.get("location")).toBe("/?signin=denied");
    expect(response.headers.getSetCookie().some((line) => line.startsWith("hd_session="))).toBe(false);
  });

  it("signs out by clearing the session", async () => {
    const { app } = setup();
    const { cookie } = await signIn(app);
    const response = await app.request(`${origin}/auth/logout`, { method: "POST", headers: { cookie, origin } });

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie().find((line) => line.startsWith("hd_session="))).toContain("Max-Age=0");
  });
});
