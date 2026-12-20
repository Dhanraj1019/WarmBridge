import { useEffect, useState } from "react";
import {
  usePreviewLocationMutation,
  type LocationContext,
  type LocationSelection,
} from "./selection-api";

/** Temporary results live only in active memory; ignore responses from older inputs. */
export function useLocationAutocomplete(
  context: LocationContext,
  input:
    | { query: string }
    | { point: { latitude: number; longitude: number } }
    | undefined,
) {
  const [load] = usePreviewLocationMutation();
  const [retryCount, retry] = useState(0);
  const key = JSON.stringify({ context, input, retryCount });
  const [result, setResult] = useState<{
    key: string;
    status: "loading" | "ready" | "error";
    rows: LocationSelection[];
  }>();
  const valid =
    !!input && (!("query" in input) || input.query.trim().length >= 3);
  useEffect(() => {
    if (!valid) return;
    let active = true;
    let request: ReturnType<typeof load> | undefined;
    const timer = setTimeout(() => {
      const { context: ctx, input: selectionInput } = JSON.parse(key) as {
        context: LocationContext;
        input: NonNullable<typeof input>;
      };
      setResult({ key, status: "loading", rows: [] });
      request = load({ context: ctx, ...selectionInput });
      void request
        .unwrap()
        .then((response) => {
          if (active) setResult({ key, status: "ready", rows: response.data });
        })
        .catch(() => {
          if (active) setResult({ key, status: "error", rows: [] });
        });
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
      request?.abort();
    };
  }, [key, valid, load]);
  return {
    rows: valid && result?.key === key ? result.rows : [],
    status: !valid
      ? ("idle" as const)
      : result?.key === key
        ? result.status
        : ("loading" as const),
    retry: () => retry((n) => n + 1),
  };
}
