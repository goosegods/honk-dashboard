const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type Tokens = {
  client_id: string;
  resource: string;
  access_token: string;
  refresh_token: string | null;
  expires_at: number;
};

export type SignInState = {
  state: string;
  verifier: string;
  client_id: string;
  redirect_uri: string;
};

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text: string) {
  const padded = text.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function importKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export function randomToken(bytes = 32) {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function challengeFor(verifier: string) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
}

export async function seal(secret: string, value: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(secret), encoder.encode(JSON.stringify(value))),
  );
  const joined = new Uint8Array(iv.length + body.length);
  joined.set(iv);
  joined.set(body, iv.length);
  return toBase64Url(joined);
}

export async function unseal<T>(secret: string, sealed: string | undefined): Promise<T | null> {
  if (!sealed) return null;
  try {
    const joined = fromBase64Url(sealed);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: joined.slice(0, 12) },
      await importKey(secret),
      joined.slice(12),
    );
    return JSON.parse(decoder.decode(plain)) as T;
  } catch {
    return null;
  }
}
