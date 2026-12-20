import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { describeError, SignedOutError } from "@/api/client";
import { liveRead } from "@/lib/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Marker } from "@/components/ui/marker";
import { isActive, loadProgress, loadRuns, sortRuns, type Progress as ProgressData, type RunRow } from "@/lib/runs";
import { useWork } from "@/lib/use-work";

type RowProps = { run: RunRow; following: Set<string>; refresh: (id: string) => void; onSignedOut: () => void };

const statusLabels: Record<RunRow["status"], string> = {
  queued: "Queued",
  running: "Running",
  awaiting_decision: "Waiting on you",
  awaiting_usage_reset: "Waiting for usage to reset",
  paused_at_limit: "Paused at the usage limit",
  completed: "Completed",
  failed: "Failed",
  stopped: "Stopped",
};

function tone(status: RunRow["status"]) {
  if (status === "awaiting_decision") return "waiting" as const;
  if (status === "failed") return "failed" as const;
  return isActive(status) ? ("running" as const) : ("idle" as const);
}

function Progress({ run: { id, status, workspaceId }, refresh, following, onSignedOut }: RowProps) {
  const [data, setData] = useState<ProgressData>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let previous: ProgressData | undefined;
    const subscription = liveRead(
      ["run/" + id],
      (signal) => loadProgress(id, previous, signal),
      (result) => {
        previous = result;
        setData(result);
        setError(undefined);
        if (result.status !== status) refresh(workspaceId);
      },
      (reason) => {
        if (reason instanceof SignedOutError) onSignedOut();
        previous = undefined;
        setData(undefined);
        setError(describeError(reason));
        refresh(workspaceId);
      },
      () => {
        previous = undefined;
        setData(undefined);
        setError("Live access ended. Refresh to check access.");
        refresh(workspaceId);
      },
      (hint) => {
        if (hint === "ready") following.add(id);
        if (hint === "denied" || hint === "offline") following.delete(id);
        return hint === "denied";
      },
    );
    return () => {
      following.delete(id);
      subscription.stop();
    };
  }, [id, status, workspaceId, refresh, following, onSignedOut]);

  if (status !== "running") return null;
  if (error) return <p role="alert" className="text-failed">{error}</p>;
  if (!data) return <p className="text-muted-foreground">Loading progress…</p>;
  return (
    <div className="space-y-2" aria-live="polite">
      {data.observation && (
        <p>
          <span className="font-medium">{data.observation.label}</span>
          <span className="text-muted-foreground"> · {data.observation.message}</span>
        </p>
      )}
      {data.checkpoint?.summaries.at(-1) && <p className="text-pretty">{data.checkpoint.summaries.at(-1)}</p>}
      {data.events.length > 0 && (
        <ol className="space-y-1 text-xs text-muted-foreground">
          {data.events.map((event) => (
            <li key={event.id} className="wrap-anywhere">
              {new Date(event.occurred_at).toLocaleTimeString()} · {event.summary}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Row({ run, refresh, following, onSignedOut }: RowProps) {
  const label = statusLabels[run.status];
  return (
    <li>
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Marker tone={tone(run.status)} label={label} />
          <div className="min-w-0 flex-1">
            <p className="font-medium wrap-anywhere">{run.title}</p>
            <p className="text-xs text-muted-foreground">{run.project}</p>
          </div>
          <Badge>{run.outcome ? `${label} · ${run.outcome.replaceAll("_", " ")}` : label}</Badge>
          <Button asChild variant="ghost" size="sm">
            <a href={run.href} target="_blank" rel="noreferrer" aria-label={`Open ${run.title} in Honkzero`}>
              Open
              <ExternalLink aria-hidden />
            </a>
          </Button>
        </div>
        {isActive(run.status) && <Progress key={run.status} run={run} following={following} refresh={refresh} onSignedOut={onSignedOut} />}
      </Card>
    </li>
  );
}

export function Runs({ onSignedOut }: { onSignedOut: () => void }) {
  const [following] = useState(() => new Set<string>());
  const alreadyFollowing = useCallback((rows: RunRow[], hint: string) =>
    hint.startsWith("feature:") && rows.some((row) => row.featureId === hint.slice(8) && following.has(row.id)),
  [following]);
  const { data: rows, error, loading, reload, refresh } = useWork(loadRuns, onSignedOut, alreadyFollowing);
  const data = rows && sortRuns(rows).slice(0, 30);
  const active = data?.filter((run) => isActive(run.status)) ?? [];
  const recent = data?.filter((run) => !isActive(run.status)) ?? [];

  return (
    <section aria-labelledby="runs-title" aria-busy={loading} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 id="runs-title" className="text-lg font-semibold">
          Runs
        </h1>
        <Button variant="outline" size="sm" onClick={() => void reload()}>
          Refresh
        </Button>
      </div>
      {error && <p role="alert" className="text-failed">{error}</p>}
      {loading && !data?.length && <p className="text-muted-foreground">Loading…</p>}
      {data && !error && !loading && data.length === 0 && <p>No runs yet. Please start a build in Honkzero to see it here.</p>}
      {active.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-base font-medium">Running</h2>
          <ul className="space-y-3">
            {active.map((run) => (
              <Row key={run.id} following={following} run={run} refresh={refresh} onSignedOut={onSignedOut} />
            ))}
          </ul>
        </div>
      )}
      {recent.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-base font-medium">Recent</h2>
          <ul className="space-y-3">
            {recent.map((run) => (
              <Row key={run.id} following={following} run={run} refresh={refresh} onSignedOut={onSignedOut} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
