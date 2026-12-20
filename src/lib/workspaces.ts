import { api, load } from "@/api/client";
import { webUrl } from "./config";

export type Workspace = {
  id: string;
  name: string;
  teams: Map<string, string>;
  topics: string[];
};

export async function directory(signal: AbortSignal): Promise<Workspace[]> {
  const [workspaces, teams] = await Promise.all([
    load(api.GET("/workspaces", { signal })),
    load(api.GET("/teams", { signal })),
  ]);
  return workspaces.data.map((workspace) => {
    const shared = workspace.kind === "shared";
    const members = shared ? teams.data.filter((team) => team.workspace === workspace.reference) : [];
    const ids = shared ? members.map((team) => team.id) : [workspace.id];
    return {
      id: workspace.id,
      name: workspace.reference,
      teams: new Map(members.map((team) => [team.id, team.reference])),
      topics: ids.flatMap((id) => [`${shared ? "team" : "personal"}/${id}`, `events/${id}`]),
    };
  }).filter((space) => space.topics.length > 0);
}

export function projectName(workspace: Workspace, team: string | null) {
  return (team && workspace.teams.get(team)) || workspace.name;
}

export function homeUrl(workspace: Workspace, team: string | null) {
  return `${webUrl()}/?view=work&home=${encodeURIComponent(team ?? workspace.id)}`;
}
