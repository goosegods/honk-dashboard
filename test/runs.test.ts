import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/api/client";
import { loadProgress, loadRuns } from "../src/lib/runs";
import { directory } from "../src/lib/workspaces";

const signal = new AbortController().signal;
const runId = "run123456789";
const event = (id: string) => ({ id, summary: id, occurred_at: "2026-01-01T00:00:00Z" });
const result = (data: unknown) => ({ data, response: Response.json(data) });
const page = (ids: string[], next_after: string, has_more = false) => result({
  events: ids.map(event), next_after, has_more, status: "running", run_id: runId,
});

afterEach(() => vi.restoreAllMocks());

it("keeps the most recent five events in server order and resumes an overlapping page", async () => {
  const request = vi.spyOn(api, "GET")
    .mockResolvedValueOnce(page(["z", "a", "d", "b", "c", "f"], "seq-6"))
    .mockResolvedValueOnce(page(["f", "g"], "seq-7", true))
    .mockResolvedValueOnce(page(["g", "e"], "seq-8"));
  const initial = await loadProgress(runId, undefined, signal);
  expect(initial.events.map((entry) => entry.id)).toEqual(["a", "d", "b", "c", "f"]);
  const updated = await loadProgress(runId, initial, signal);
  expect(updated.events.map((entry) => entry.id)).toEqual(["b", "c", "f", "g", "e"]);
  expect(updated.next_after).toBe("seq-8");
  expect(request).toHaveBeenNthCalledWith(1, "/runs/{run_id}/progress", {
    params: { path: { run_id: runId }, query: { tail: "true" } }, signal,
  });
  expect(request).toHaveBeenNthCalledWith(2, "/runs/{run_id}/progress", {
    params: { path: { run_id: runId }, query: { after: "seq-6" } }, signal,
  });
  expect(request).toHaveBeenNthCalledWith(3, "/runs/{run_id}/progress", {
    params: { path: { run_id: runId }, query: { after: "seq-7" } }, signal,
  });
});

it("uses the tail to bound a large gap to three reads", async () => {
  const request = vi.spyOn(api, "GET")
    .mockResolvedValueOnce(page(["b"], "seq-2", true))
    .mockResolvedValueOnce(page(["c"], "seq-3", true))
    .mockResolvedValueOnce(page(["latest"], "seq-5000"));
  const updated = await loadProgress(runId, {
    status: "running", events: [], next_after: "seq-1", checkpoint: null, observation: null,
  }, signal);
  expect(updated.events.map((entry) => entry.id)).toEqual(["latest"]);
  expect(request).toHaveBeenLastCalledWith("/runs/{run_id}/progress", {
    params: { path: { run_id: runId }, query: { tail: "true" } }, signal,
  });
});

it("reads each accessible workspace once and never walks all feature pages to fill in run titles", async () => {
  const request = vi.spyOn(api, "GET")
    .mockResolvedValueOnce(result({ data: [
      { id: "shared", kind: "shared", reference: "work" },
      { id: "private", kind: "personal", reference: "me" },
      { id: "empty", kind: "shared", reference: "unavailable" },
    ] }))
    .mockResolvedValueOnce(result({ data: [{ id: "one", reference: "work/one", workspace: "work" }] }))
    .mockResolvedValueOnce(result({ data: [{ id: runId, team_id: "one", feature_id: "brief" }] }))
    .mockResolvedValueOnce(result({ data: [{ id: "brief", web_path: "/work/features/1", brief: { title: "Test" } }], next_before: "more" }));
  const spaces = await directory(signal);
  expect(spaces.map((space) => space.topics)).toEqual([["team/one", "events/one"], ["personal/private", "events/private"]]);
  const rows = await loadRuns(spaces[0]!, signal);
  expect(rows[0]).toMatchObject({ title: "Test", project: "work/one", href: "https://honkzero.com/work/features/1" });
  expect(request).toHaveBeenCalledTimes(4);
});
