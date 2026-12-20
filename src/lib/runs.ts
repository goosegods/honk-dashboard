import { api, load } from "@/api/client";
import type { components } from "@/api/schema";
import { webUrl } from "@/lib/config";
import { homeUrl, projectName, type Workspace } from "./workspaces";

type Schemas = components["schemas"];

export type RunRow = {
  id: string;
  workspaceId: string;
  featureId: string | null;
  project: string;
  title: string;
  status: Schemas["RunStatus"];
  outcome: Schemas["Run"]["outcome"];
  createdAt: string;
  href: string;
};

const activeStatuses: Schemas["RunStatus"][] = ["queued", "running", "awaiting_decision", "awaiting_usage_reset", "paused_at_limit"];

export const isActive = (status: Schemas["RunStatus"]) => activeStatuses.includes(status);

export function sortRuns(rows: RunRow[]) {
  return [...rows].sort(
    (a, b) => Number(isActive(b.status)) - Number(isActive(a.status)) || b.createdAt.localeCompare(a.createdAt),
  );
}

export async function loadRuns(workspace: Workspace, signal: AbortSignal): Promise<RunRow[]> {
  const path = { workspace: workspace.id };
  const [runs, features] = await Promise.all([
    load(api.GET("/workspaces/{workspace}/runs", { params: { path }, signal })),
    load(api.GET("/workspaces/{workspace}/features", { params: { path }, signal })),
  ]);
  const briefs = new Map(features.data.map((feature) => [feature.id, feature]));
  return runs.data.map((run) => {
    const feature = run.feature_id && briefs.get(run.feature_id);
    return {
      id: run.id,
      workspaceId: workspace.id,
      featureId: run.feature_id,
      project: projectName(workspace, run.team_id),
      title: feature ? feature.brief.title : `${run.kind} run`,
      status: run.status,
      outcome: run.outcome,
      createdAt: run.created_at,
      href: feature ? webUrl() + feature.web_path : homeUrl(workspace, run.team_id),
    };
  });
}

export type Progress = Pick<Schemas["RunProgress"], "observation" | "checkpoint" | "status" | "events" | "next_after">;

export async function loadProgress(runId: string, previous: Progress | undefined, signal: AbortSignal): Promise<Progress> {
  const page = (after?: string | null) => load(
    api.GET("/runs/{run_id}/progress", {
      params: { path: { run_id: runId }, query: after ? { after } : { tail: "true" } },
      signal,
    }),
  );
  let after = previous?.next_after;
  let events = previous?.events ?? [];
  // Rails orders these by sequence, not by timestamp or opaque public ID.
  // Long outages need only the tail, even when hundreds of pages were missed.
  for (let count = 0; ; count++) {
    const result = await page(after);
    if (result.run_id !== runId) throw new Error("Unexpected run progress.");
    const visible = new Map((after ? events : []).map((event) => [event.id, event]));
    for (const event of result.events) visible.set(event.id, event);
    events = [...visible.values()].slice(-5);
    if (!result.has_more) {
      return {
        events,
        observation: result.observation,
        checkpoint: result.checkpoint,
        status: result.status,
        next_after: result.next_after ?? after ?? null,
      };
    }
    if (!after) throw new Error("Invalid progress page.");
    after = count === 0 && result.next_after !== after ? result.next_after : null;
  }
}
