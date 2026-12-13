import { allPages, api, load } from "@/api/client";
import type { components } from "@/api/schema";
import { webUrl } from "@/lib/config";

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

export function describeFinding(project: string, finding: Schemas["RunFinding"], runPath: string): InboxItem {
  return {
    key: `finding-${finding.id}`,
    kind: "finding",
    project,
    title: finding.title,
    summary: finding.body,
    action: "Read the finding",
    command: null,
    href: `${webUrl()}${runPath}`,
  };
}

async function loadProject(project: Schemas["AccountProject"]) {
  const path = { project_id: project.id };
  const [features, runs] = await Promise.all([
    allPages((before) =>
      api.GET("/projects/{project_id}/features", { params: { path, query: { view: "inbox", before } } }),
    ),
    allPages((before) =>
      api.GET("/projects/{project_id}/runs", { params: { path, query: { status: "awaiting_decision", before } } }),
    ),
  ]);
  const items: InboxItem[] = [];
  const runIds = new Set<string>();

  const waiting = features.filter((feature) => feature.inbox?.section === "decisions");
  await Promise.all(
    waiting.map(async (feature) => {
      const detail = await load(
        api.GET("/projects/{project_id}/features/{feature_id}", { params: { path: { ...path, feature_id: feature.id } } }),
      );
      const step = describeStep(detail.next_step);
      if (feature.inbox?.run_id) runIds.add(feature.inbox.run_id);
      items.push({
        key: `feature-${feature.id}`,
        ...step,
        project: project.qualified_name,
        title: feature.brief.title,
        href: `${webUrl()}${feature.web_path}`,
      });
    }),
  );

  const featureRuns = new Set(waiting.map((feature) => feature.inbox?.run_id));
  await Promise.all(
    runs
      .filter((run) => !featureRuns.has(run.id))
      .map(async (run) => {
        const detail = await load(
          api.GET("/projects/{project_id}/runs/{run_id}", { params: { path: { ...path, run_id: run.id } } }),
        );
        runIds.add(run.id);
        if (!detail.next_step) return;
        items.push({
          key: `run-${run.id}`,
          ...describeStep(detail.next_step),
          project: project.qualified_name,
          title: `${run.kind} run`,
          href: `${webUrl()}${project.web_path}`,
        });
      }),
  );

  await Promise.all(
    [...runIds].map(async (run_id) => {
      const findings = await allPages((before) =>
        api.GET("/projects/{project_id}/runs/{run_id}/findings", { params: { path: { ...path, run_id }, query: { before } } }),
      );
      for (const finding of findings.filter((entry) => entry.disposition === "open")) {
        items.push(describeFinding(project.qualified_name, finding, project.web_path));
      }
    }),
  );
  return items;
}

export async function loadInbox() {
  const projects = await allPages((before) => api.GET("/projects", { params: { query: { before } } }));
  const items = (await Promise.all(projects.map(loadProject))).flat();
  return { items, projectCount: projects.length };
}
