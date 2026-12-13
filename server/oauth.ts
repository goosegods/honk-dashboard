export type Metadata = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
  revocation_endpoint?: string;
};

export type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
};

export const scope = "read write build review decide publish";

async function readJson<T>(response: Response, what: string): Promise<T> {
  if (!response.ok) throw new Error(`${what} failed with status ${response.status}`);
  return (await response.json()) as T;
}

export async function discover(baseUrl: string) {
  return readJson<Metadata>(await fetch(`${baseUrl}/.well-known/oauth-authorization-server`), "Discovery");
}

export async function register(metadata: Metadata, redirectUri: string) {
  const response = await fetch(metadata.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Honk dashboard",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope,
    }),
  });
  return (await readJson<{ client_id: string }>(response, "Registration")).client_id;
}

export async function requestTokens(metadata: Metadata, form: Record<string, string>) {
  const response = await fetch(metadata.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form),
  });
  return readJson<TokenResponse>(response, "Token request");
}
