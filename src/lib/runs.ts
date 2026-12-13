import { allPages, api, load } from "@/api/client";
import type { components } from "@/api/schema";
import { webUrl } from "@/lib/config";

type Schemas = components["schemas"];

export type RunRow = {
  id: string;
  projectId: string;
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

async function loadProjectRuns(project: Schemas["AccountProject"]): Promise<RunRow[]> {
  const path = { project_id: project.id };
  const [runs, features] = await Promise.all([
    load(api.GET("/projects/{project_id}/runs", { params: { path } })),
    allPages((before) => api.GET("/projects/{project_id}/features", { params: { path, query: { before } } })),
  ]);
  const titles = new Map(features.map((feature) => [feature.id, feature.brief.title]));
  return runs.data.map((run) => ({
    id: run.id,
    projectId: project.id,
    project: project.qualified_name,
    title: (run.feature_id && titles.get(run.feature_id)) || `${run.kind} run`,
    status: run.status,
    outcome: run.outcome,
    createdAt: run.created_at,
    href: `${webUrl()}${project.web_path}`,
  }));
}

export async function loadRuns() {
  const projects = await allPages((before) => api.GET("/projects", { params: { query: { before } } }));
  return sortRuns((await Promise.all(projects.map(loadProjectRuns))).flat()).slice(0, 30);
}

export async function loadProgress(projectId: string, runId: string, after?: string) {
  return load(
    api.GET("/projects/{project_id}/runs/{run_id}/progress", {
      params: { path: { project_id: projectId, run_id: runId }, query: after ? { after } : {} },
    }),
  );
}
