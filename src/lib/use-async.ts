import { useCallback, useEffect, useRef, useState } from "react";
import { describeError, SignedOutError } from "@/api/client";

export function useAsync<T>(load: () => Promise<T>, pollMs?: number, onSignedOut?: () => void) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  const signedOutRef = useRef(onSignedOut);
  useEffect(() => {
    loadRef.current = load;
    signedOutRef.current = onSignedOut;
  });

  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(undefined);
    } catch (caught) {
      if (caught instanceof SignedOutError) signedOutRef.current?.();
      setError(describeError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    if (!pollMs) return;
    const timer = setInterval(() => void reload(), pollMs);
    return () => clearInterval(timer);
  }, [reload, pollMs]);

  return { data, error, loading, reload };
}
