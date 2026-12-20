import { allPages, api, load } from "@/api/client";
import type { components } from "@/api/schema";
import { webUrl } from "@/lib/config";
import { homeUrl, projectName, type Workspace } from "./workspaces";

type Schemas = components["schemas"];
type NextStep = Schemas["NextStep"];

export type InboxItem = {
  key: string;
  kind: "decision" | "review" | "finding";
  project: string;
  title: string;
  summary: string;
  action: string;
  command: string | null;
  href: string;
};

const actionLabels: Record<NextStep["action"], string> = {
  build: "Start the build",
  draft: "Write the brief",
  follow_draft: "Follow the draft",
  approve_draft: "Approve the draft",
  follow_question: "Follow the question",
  approve_task: "Approve the task",
  follow_task: "Follow the task",
  ask: "Answer the question",
  wait: "Wait",
  request_review: "Request a review",
  revise_or_keep: "Revise or keep",
  allow_round_or_stop: "Allow another round or stop",
  human_review: "Review the change",
  publish: "Publish",
  merge: "Merge",
  approve_deploy: "Approve the deploy",
  approve_commands: "Approve the commands",
  ship: "Ship",
  verify: "Verify",
  check_publication: "Check the publication",
  retry: "Retry",
  recover: "Recover",
  stop: "Stop",
  none: "Nothing to do",
};

const reviewActions: NextStep["action"][] = ["request_review", "revise_or_keep", "allow_round_or_stop", "human_review"];

export function describeStep(step: NextStep) {
  return {
    kind: reviewActions.includes(step.action) ? ("review" as const) : ("decision" as const),
    action: actionLabels[step.action],
    summary: step.summary,
    command: step.cli,
  };
}

export function describeFinding(project: string, finding: Schemas["RunFinding"], href: string): InboxItem {
  return {
    key: `finding-${finding.id}`,
    kind: "finding",
    project,
    title: finding.title,
    summary: finding.body,
    action: "Read the finding",
    command: null,
    href,
  };
}

export async function loadInbox(workspace: Workspace, signal: AbortSignal) {
  const path = { workspace: workspace.id };
  const [features, runs] = await Promise.all([
    allPages((before) =>
      api.GET("/workspaces/{workspace}/features", { params: { path, query: { view: "inbox", before } }, signal }),
    ),
    allPages((before) =>
      api.GET("/workspaces/{workspace}/runs", { params: { path, query: { status: "awaiting_decision", before } }, signal }),
    ),
  ]);
  const tasks: (() => Promise<InboxItem[]>)[] = [];
  const findings = new Map<string, { project: string; href: string }>();
  const waiting = features.filter((feature) => feature.inbox?.section === "decisions");
  for (const feature of waiting) {
    const project = projectName(workspace, feature.team_id);
    if (feature.inbox?.run_id) findings.set(feature.inbox.run_id, { project, href: webUrl() + feature.web_path });
    tasks.push(async () => {
      const detail = await load(
        api.GET("/features/{feature_id}", { params: { path: { feature_id: feature.id }, query: { view: "summary" } }, signal }),
      );
      return [{
        key: `feature-${feature.id}`,
        ...describeStep(detail.next_step),
        project,
        title: feature.brief.title,
        href: webUrl() + feature.web_path,
      }];
    });
  }
  for (const run of runs) {
    if (findings.has(run.id)) continue;
    const project = projectName(workspace, run.team_id);
    const href = homeUrl(workspace, run.team_id);
    findings.set(run.id, { project, href });
    tasks.push(async () => {
      const detail = await load(api.GET("/runs/{run_id}", { params: { path: { run_id: run.id } }, signal }));
      if (!detail.next_step) return [];
      return [{
        key: `run-${run.id}`,
        ...describeStep(detail.next_step),
        project,
        title: `${run.kind} run`,
        href,
      }];
    });
  }
  for (const [run_id, source] of findings) {
    tasks.push(async () => {
      const entries = await allPages((before) =>
        api.GET("/runs/{run_id}/findings", { params: { path: { run_id }, query: { before } }, signal }),
      );
      return entries.filter((entry) => entry.disposition === "open")
        .map((entry) => describeFinding(source.project, entry, source.href));
    });
  }

  // Fetch findings alongside decisions. A long inbox still has at most four detail reads in flight.
  const items: InboxItem[][] = [];
  let next = 0;
  async function worker() {
    while (next < tasks.length && !signal.aborted) {
      const index = next++;
      items[index] = await tasks[index]!();
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, worker));
  return items.flat();
}
