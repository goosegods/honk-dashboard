import { cn } from "@/lib/utils";

const tones = { waiting: "bg-waiting", running: "bg-running", failed: "bg-failed", idle: "bg-muted-foreground" };

export function Marker({ tone, label }: { tone: keyof typeof tones; label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className={cn("inline-block size-2 shrink-0 rotate-45 rounded-xs", tones[tone])} />
  );
}
