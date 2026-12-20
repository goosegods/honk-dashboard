import { useCallback, useEffect, useRef, useState } from "react";
import { describeError, SignedOutError } from "@/api/client";
import { liveRead, watchVisibility } from "./live";
import { directory, type Workspace } from "./workspaces";

export function useWork<T>(
  load: (workspace: Workspace, signal: AbortSignal) => Promise<T[]>,
  onSignedOut: () => void,
  skip?: (rows: T[], hint: string) => boolean,
) {
  const [data, setData] = useState<T[]>();
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [revision, advance] = useState(0);
  const refreshers = useRef(new Map<string, () => void>());
  const refresh = useCallback((id: string) => refreshers.current.get(id)?.(), []);
  const reload = useCallback(() => advance((n) => n + 1), []);

  useEffect(() => {
    const unwatch = watchVisibility(reload);
    const controller = new AbortController();
    const subscriptions: Array<{ stop: () => void }> = [];
    const rows = new Map<string, T[]>();
    const errors = new Map<string, string>();
    const entries = refreshers.current;
    const fail = (id: string, reason: unknown) => {
      if (reason instanceof SignedOutError) onSignedOut();
      errors.set(id, describeError(reason));
      rows.set(id, []);
    };
    const start = async () => {
      if (controller.signal.aborted) return;
      setData(undefined);
      setError(undefined);
      setLoading(true);
      if (document.hidden) return;
      try {
        const spaces = await directory(controller.signal);
        if (controller.signal.aborted) return;
        setCount(spaces.length);
        const publish = () => {
          setData(spaces.flatMap((space) => rows.get(space.id) ?? []));
          setLoading(rows.size < spaces.length);
          setError(errors.values().next().value);
        };
        if (!spaces.length) publish();
        for (const space of spaces) {
          const id = space.id;
          const subscription = liveRead(
            space.topics,
            (signal) => load(space, signal),
            (items) => { rows.set(id, items); errors.delete(id); publish(); },
            (reason) => { fail(id, reason); publish(); },
            () => { rows.delete(id); publish(); },
            (hint) => skip?.(rows.get(id) ?? [], hint) ?? false,
          );
          entries.set(id, subscription.refresh);
          subscriptions.push(subscription);
        }
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof SignedOutError) onSignedOut();
        setError(describeError(reason));
        setLoading(false);
      }
    };
    queueMicrotask(start);
    return () => {
      controller.abort();
      subscriptions.forEach((subscription) => subscription.stop());
      entries.clear();
      unwatch();
    };
  }, [revision, onSignedOut, load, skip, reload]);

  return { data, error, loading, count, reload, refresh };
}
