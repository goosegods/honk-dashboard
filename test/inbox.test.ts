import { describe, expect, it } from "vitest";
import type { components } from "../src/api/schema";
import { describeStep } from "../src/lib/inbox";

const base = {
  summary: "Review the change.",
  actor: "requester",
  step_id: null,
  decision_id: null,
  blockers: [],
  blocked_by: [],
  cli: "honk feature next 12 --yes",
  mcp_tool: null,
} satisfies Omit<components["schemas"]["NextStep"], "action">;

describe("inbox next steps", () => {
  it("files review actions under reviews and everything else under decisions", () => {
    expect(describeStep({ ...base, action: "human_review" }).kind).toBe("review");
    expect(describeStep({ ...base, action: "approve_deploy" }).kind).toBe("decision");
  });

  it("carries the summary and command from the next step", () => {
    expect(describeStep({ ...base, action: "publish" })).toMatchObject({
      action: "Publish",
      summary: "Review the change.",
      command: "honk feature next 12 --yes",
    });
  });
});
