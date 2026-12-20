import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Marker } from "@/components/ui/marker";
import { loadInbox, type InboxItem } from "@/lib/inbox";
import { useWork } from "@/lib/use-work";

const sections: { kind: InboxItem["kind"]; title: string }[] = [
  { kind: "decision", title: "Decisions" },
  { kind: "review", title: "Reviews" },
  { kind: "finding", title: "Findings" },
];

function Row({ item }: { item: InboxItem }) {
  return (
    <li>
      <Card className="flex flex-wrap items-start gap-4 p-4">
        <Marker tone="waiting" label="Waiting on you" />
        <div className="min-w-0 grow basis-56 space-y-1">
          <p className="font-medium wrap-anywhere">{item.title}</p>
          <p className="text-xs text-muted-foreground">{item.project}</p>
          <p className="text-pretty wrap-anywhere">{item.summary}</p>
          {item.command && <code className="block text-xs text-muted-foreground wrap-anywhere">{item.command}</code>}
        </div>
        <Button asChild variant="outline">
          <a href={item.href} target="_blank" rel="noreferrer" aria-label={`${item.action}: ${item.title}`}>
            {item.action}
            <ExternalLink aria-hidden />
          </a>
        </Button>
      </Card>
    </li>
  );
}

export function Inbox({ onSignedOut }: { onSignedOut: () => void }) {
  const { data, count, error, loading, reload } = useWork(loadInbox, onSignedOut);

  return (
    <section aria-labelledby="inbox-title" aria-busy={loading} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 id="inbox-title" className="text-lg font-semibold">
          Inbox
        </h1>
        <Button variant="outline" size="sm" onClick={() => void reload()}>
          Refresh
        </Button>
      </div>
      {error && <p role="alert" className="text-failed">{error}</p>}
      {loading && !data?.length && <p className="text-muted-foreground">Loading…</p>}
      {data && !error && !loading && count === 0 && (
        <p>No workspaces yet. Please connect a repository in Honkzero to see your work here.</p>
      )}
      {data && !error && !loading && count > 0 && data.length === 0 && <p>Nothing is waiting on you.</p>}
      {data &&
        sections.map(({ kind, title }) => {
          const items = data.filter((item) => item.kind === kind);
          if (items.length === 0) return null;
          return (
            <div key={kind} className="space-y-3">
              <h2 className="text-base font-medium">
                {title} <span className="text-muted-foreground">{items.length}</span>
              </h2>
              <ul className="space-y-3">
                {items.map((item) => (
                  <Row key={item.key} item={item} />
                ))}
              </ul>
            </div>
          );
        })}
    </section>
  );
}
