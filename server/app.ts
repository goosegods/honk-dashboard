import { checksHeader, relay, validTopic, waitForChecks, type Live } from "./live";
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { challengeFor, randomToken, seal, unseal, type SignInState, type Tokens } from "./session";
import { discover, register, requestTokens, scope, type Metadata, type TokenResponse } from "./oauth";

export type Config = {
  live?: Live;
  sessionSecret: string;
  honkzeroUrl: string;
};

const sessionCookie = "hd_session";
const signInCookie = "hd_signin";
const refreshMarginMs = 30_000;
const sessionDays = 30;
const refreshShareMs = 60_000;

function toTokens(response: TokenResponse, clientId: string, resource: string, previous?: Tokens): Tokens {
  return {
    client_id: clientId,
    resource,
    access_token: response.access_token,
    refresh_token: response.refresh_token ?? previous?.refresh_token ?? null,
    expires_at: Date.now() + (response.expires_in ?? 3600) * 1000,
  };
}

export function createApp(config: Config) {
  const app = new Hono();
  const baseUrl = config.honkzeroUrl.replace(/\/$/, "");
  const resource = `${baseUrl}/api/v1`;
  let metadata: Promise<Metadata> | undefined;
  const clients = new Map<string, string>();
  const refreshes = new Map<string, { tokens: Promise<Tokens>; at: number }>();

  const getMetadata = () => {
    metadata ??= discover(baseUrl).catch((error: unknown) => {
      metadata = undefined;
      throw error;
    });
    return metadata;
  };

  const cookieOptions = (c: Context, path: string, maxAge: number) => ({
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax" as const,
    path,
    maxAge,
  });

  const saveSession = async (c: Context, tokens: Tokens) =>
    setCookie(c, sessionCookie, await seal(config.sessionSecret, tokens), cookieOptions(c, "/", sessionDays * 86400));

  const sameOrigin = (c: Context) => c.req.header("origin") === new URL(c.req.url).origin;

  const refresh = (tokens: Tokens) => {
    const token = tokens.refresh_token as string;
    for (const [key, entry] of refreshes) if (Date.now() - entry.at > refreshShareMs) refreshes.delete(key);
    let pending = refreshes.get(token);
    if (!pending) {
      const tokensPromise = getMetadata()
        .then((meta) => requestTokens(meta, { resource, client_id: tokens.client_id, grant_type: "refresh_token", refresh_token: token }))
        .then((response) => toTokens(response, tokens.client_id, resource, tokens));
      tokensPromise.catch(() => refreshes.delete(token));
      pending = { tokens: tokensPromise, at: Date.now() };
      refreshes.set(token, pending);
    }
    return pending.tokens;
  };

  const currentTokens = async (c: Context) => {
    const tokens = await unseal<Tokens>(config.sessionSecret, getCookie(c, sessionCookie));
    if (!tokens || tokens.resource !== resource) return null;
    if (tokens.expires_at - refreshMarginMs > Date.now()) return tokens;
    if (!tokens.refresh_token) {
      deleteCookie(c, sessionCookie, { path: "/" });
      return null;
    }
    try {
      const renewed = await refresh(tokens);
      await saveSession(c, renewed);
      return renewed;
    } catch {
      deleteCookie(c, sessionCookie, { path: "/" });
      return null;
    }
  };

  app.get("/auth/login", async (c) => {
    const redirectUri = `${new URL(c.req.url).origin}/auth/callback`;
    try {
      const meta = await getMetadata();
      let clientId = clients.get(redirectUri);
      if (!clientId) {
        clientId = await register(meta, redirectUri);
        clients.set(redirectUri, clientId);
      }
      const state: SignInState = {
        state: randomToken(),
        verifier: randomToken(48),
        client_id: clientId,
        redirect_uri: redirectUri,
      };
      setCookie(c, signInCookie, await seal(config.sessionSecret, state), cookieOptions(c, "/auth", 600));
      const url = new URL(meta.authorization_endpoint);
      url.search = new URLSearchParams({
        resource,
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope,
        state: state.state,
        code_challenge: await challengeFor(state.verifier),
        code_challenge_method: "S256",
      }).toString();
      return c.redirect(url.toString());
    } catch {
      return c.redirect("/?signin=unavailable");
    }
  });

  app.get("/auth/callback", async (c) => {
    const pending = await unseal<SignInState>(config.sessionSecret, getCookie(c, signInCookie));
    deleteCookie(c, signInCookie, { path: "/auth" });
    const query = new URL(c.req.url).searchParams;
    if (!pending || query.get("state") !== pending.state) return c.redirect("/?signin=failed");
    const code = query.get("code");
    if (query.get("error") || !code) return c.redirect("/?signin=denied");
    try {
      const meta = await getMetadata();
      const issuer = query.get("iss");
      if (issuer && issuer !== meta.issuer) return c.redirect("/?signin=failed");
      const response = await requestTokens(meta, {
        resource,
        grant_type: "authorization_code",
        code,
        client_id: pending.client_id,
        redirect_uri: pending.redirect_uri,
        code_verifier: pending.verifier,
      });
      await saveSession(c, toTokens(response, pending.client_id, resource));
      return c.redirect("/");
    } catch {
      return c.redirect("/?signin=failed");
    }
  });

  app.get("/auth/session", async (c) => {
    c.header("cache-control", "no-store");
    return c.json({ signed_in: (await currentTokens(c)) !== null, honkzero_url: baseUrl });
  });

  app.post("/auth/logout", async (c) => {
    if (!sameOrigin(c)) return c.json({ code: "forbidden", message: "Cross-site request refused." }, 403);
    const tokens = await unseal<Tokens>(config.sessionSecret, getCookie(c, sessionCookie));
    deleteCookie(c, sessionCookie, { path: "/" });
    const token = tokens?.refresh_token ?? tokens?.access_token;
    if (token && tokens?.resource === resource) {
      const meta = await getMetadata().catch(() => null);
      if (meta?.revocation_endpoint) {
        await fetch(meta.revocation_endpoint, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token, client_id: tokens.client_id }),
        }).catch(() => null);
      }
    }
    return c.body(null, 204);
  });

  app.get("/auth/live/:kind/:id", async (c) => {
    if (!sameOrigin(c)) return c.body(null, 403);
    const { kind, id } = c.req.param();
    if (!config.live || !validTopic(kind, id) || new URL(c.req.url).search || c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return c.body(null, 400);
    }
    const tokens = await unseal<Tokens>(config.sessionSecret, getCookie(c, sessionCookie));
    if (!tokens || tokens.resource !== resource || tokens.expires_at <= Date.now()) return c.body(null, 401);
    return config.live.upgrade(c, relay(config.live, baseUrl, tokens, kind, id));
  });

  app.all("/api/*", async (c) => {
    const path = new URL(c.req.url).pathname.slice("/api".length);
    if (path.split("/").some((part) => /^(\.|%2e){1,2}$/i.test(part))) {
      return c.json({ code: "bad_request", message: "Invalid path." }, 400);
    }
    const safeMethod = c.req.method === "GET" || c.req.method === "HEAD";
    if (!safeMethod && !sameOrigin(c)) {
      return c.json({ code: "forbidden", message: "Cross-site request refused." }, 403);
    }
    const tokens = await currentTokens(c);
    if (!tokens) return c.json({ code: "signed_out", message: "Please sign in to Honkzero." }, 401);

    const target = new URL(`${baseUrl}/api/v1${path}`);
    target.search = new URL(c.req.url).search;
    const headers = new Headers({ authorization: `Bearer ${tokens.access_token}`, accept: "application/json" });
    const contentType = c.req.header("content-type");
    if (contentType) headers.set("content-type", contentType);
    const init: RequestInit = {
      signal: c.req.raw.signal,
      redirect: "manual",
      method: c.req.method,
      headers,
      body: safeMethod ? undefined : await c.req.arrayBuffer(),
    };
    let upstream = await fetch(target, init);
    const ticket = upstream.status === 503 && upstream.headers.get(checksHeader);
    if (config.live && ticket && c.req.method === "GET" &&
        await waitForChecks(config.live, baseUrl, tokens, ticket, c.req.raw.signal)) {
      await upstream.body?.cancel();
      upstream = await fetch(target, init);
    }
    if (upstream.status === 401) deleteCookie(c, sessionCookie, { path: "/" });
    return c.body(await upstream.arrayBuffer(), upstream.status as ContentfulStatusCode, {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    });
  });

  return app;
}
