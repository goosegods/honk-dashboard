# honk-dashboard

A small, working Honk dashboard to start from. It shows two screens: an **Inbox** with everything waiting on you (decisions, reviews and findings, each with the action it needs) and **Runs** with running and recent runs and live step progress.

It is a foundation, not a finished design. Your agent is meant to reshape it with the `honk-dashboard` skill: it asks what you check first, how you like things to look, and builds a dashboard that is yours.

Built with Vite, React, TypeScript, Tailwind and shadcn/ui components, plus a small Hono server. The same server code runs under Node and on Cloudflare Workers.

## How it works

- You sign in to Honkzero in the browser with OAuth (authorization code and PKCE). The app registers itself with dynamic client registration, using the endpoints at `https://honkzero.com/.well-known/oauth-authorization-server`.
- The Hono server keeps your access and refresh tokens in an encrypted, httpOnly cookie. The browser never sees a token.
- The browser calls `/api/*` on the Hono server, which adds your token and forwards the call to the Honkzero API.
- The typed API client in `src/api/schema.d.ts` is generated from `https://honkzero.com/api/openapi.yaml`.

## Run it locally

```sh
npm ci
cp .env.example .env
```

Set `SESSION_SECRET` in `.env` to a long random string, for example the output of `openssl rand -base64 32`. Without it, you are signed out each time the server restarts.

```sh
npm run dev
```

Open http://localhost:5173 and sign in to Honkzero. The web app runs on port 5173 and the server on 8787 (`PORT`).

`npm start` serves the built app and the server together on one port after `npm run build`.

## Deploy to Cloudflare Workers

```sh
npx wrangler secret put SESSION_SECRET
npm run deploy
```

`npm run deploy` builds the app and runs `wrangler deploy`. Set `HONKZERO_URL` in `wrangler.jsonc` under `vars` only if you use a Honkzero other than `https://honkzero.com`. Each person who opens a shared, deployed dashboard signs in as themselves.

## Generate the API client again

```sh
npm run generate
```

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Notes

- The Inbox and Runs read the first page of each project's features and runs. The Inbox links each item to Honkzero, where you act on it.
- The dashboard offers no deletes. If you add one, follow the API: the first call returns what would go, and the person types the name to confirm.
