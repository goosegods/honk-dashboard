import { createApp } from "./app";

type Env = {
  SESSION_SECRET: string;
  HONKZERO_URL?: string;
};

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env) {
    app ??= createApp({ sessionSecret: env.SESSION_SECRET, honkzeroUrl: env.HONKZERO_URL ?? "https://honkzero.com" });
    return app.fetch(request);
  },
};
