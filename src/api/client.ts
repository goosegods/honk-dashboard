import createClient from "openapi-fetch";
import type { paths } from "./schema";

export class SignedOutError extends Error {}

export const api = createClient<paths>({ baseUrl: "/api" });

api.use({
  onResponse({ response }) {
    if (response.status === 401) throw new SignedOutError();
  },
});

export function describeError(error: unknown) {
  if (error instanceof SignedOutError) return "Please sign in to Honkzero.";
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "Honkzero did not answer. Please reload.";
}

export async function load<T>(request: Promise<{ data?: T; error?: unknown }>) {
  const { data, error } = await request;
  if (data === undefined) throw new Error(describeError(error));
  return data;
}

type Page<T> = { data: T[]; next_before: string | null };

export async function allPages<T>(request: (before?: string) => Promise<{ data?: Page<T>; error?: unknown }>) {
  const items: T[] = [];
  let before: string | undefined;
  do {
    const page = await load(request(before));
    items.push(...page.data);
    before = page.next_before ?? undefined;
  } while (before);
  return items;
}
