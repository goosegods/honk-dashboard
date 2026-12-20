# honk-dashboard

A small, working Honk dashboard to start from. It shows two screens: an **Inbox** with everything waiting on you (decisions, reviews and findings, each with the action it needs) and **Runs** with running and recent runs and live step progress.

It is a foundation, not a finished design. Your agent is meant to reshape it with the `honk-dashboard` skill: it asks what you check first, how you like things to look, and builds a dashboard that is yours.

Built with Vite, React, TypeScript, Tailwind and shadcn/ui components, plus a small Hono server. The same server code runs under Node and on Cloudflare Workers.

## How it works

- You sign in to Honkzero in the browser with OAuth (authorization code and PKCE). The dashboard requests the Work OAuth resource at `/api/v1` and registers itself using the endpoints at `https://honkzero.com/.well-known/oauth-authorization-server`.
- The Hono server keeps the OAuth client ID, resource and tokens in an encrypted HttpOnly cookie. Browser code cannot read the tokens.
- The browser calls `/api/*` on the Hono server, which adds your token and forwards the call to the Honkzero API.
- The typed API client in `src/api/schema.d.ts` is generated from `https://honkzero.com/api/openapi.yaml`.

## Live updates

The browser opens same-origin WebSockets under `/auth/live/`. The server uses the signed-in session to subscribe to Honkzero over Action Cable. It sends the browser a signal to refresh, keeping credentials and private event payloads on the server. Reads still go through the API with the current account and repository permissions. If a GET returns a pending repository check, the server can wait up to 15 seconds for that exact check and repeat the GET once. It never retries writes.

Each personal workspace or team has a feature subscription and a workspace event subscription. Each visible active run also has its own progress subscription. A change to one running build normally fetches only that run's progress. The Inbox loads all pages of workspace inbox summaries and waiting runs, then reads decisions and findings with up to four concurrent detail requests per workspace. Runs shows up to 30 rows, active first, from the first page per workspace. Older features outside the first page use a run label in place of the brief title.

Progress starts at the latest page and keeps the last five distinct events in server order. A reconnect uses the saved cursor for up to two pages before jumping to the latest page. A hidden tab releases its subscriptions. Returning to the tab, going back online or selecting **Refresh** reloads the directory and opens fresh subscriptions. A lost connection gets up to three reconnect attempts. There is no timer that polls for data.

Use **Refresh** if a notification is missed or a socket is unavailable. Some changes, including workspace membership and the start of a run without a feature, have no dedicated event. A denied subscription stops following that stream. The dashboard clears the affected data and rechecks access through the API.

## Run it locally

Use Node.js 22.19 or later.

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

For a self-hosted dashboard, forward WebSocket upgrades and preserve the original host and origin. This version uses the Work audience explicitly. People with cookies from earlier versions need to sign in again.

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

- The Inbox links each item to Honkzero, where you act on it.
- The dashboard offers no deletes. If you add one, follow the API: the first call returns what would go, and the person types the name to confirm.
