import { useRef, useState } from "react";
export function useSubmission(formatError?: (failure: unknown) => string) {
  const attempts = useRef(new Map<string, string>());
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState("");
  return {
    error,
    pending,
    success,
    submit: async (
      body: unknown,
      action: (key: string) => Promise<void>,
      notice = "",
    ) => {
      if (inFlight.current) return;
      const serialized = JSON.stringify(body);
      let key = attempts.current.get(serialized);
      if (!key) {
        key = crypto.randomUUID();
        attempts.current.set(serialized, key);
      }
      inFlight.current = true;
      setPending(true);
      setError("");
      setSuccess("");
      try {
        await action(key);
        attempts.current.delete(serialized);
        setSuccess(notice);
      } catch (failure) {
        const code =
          failure && typeof failure === "object" && "status" in failure
            ? failure.status
            : undefined;
        setError(
          formatError
            ? formatError(failure)
            : code === 409
              ? "This record changed or needs review. Refresh its details before submitting again."
              : code === 400
                ? "Check the required fields, coordinate pair and privacy review."
                : "The result could not be confirmed. Retry the unchanged submission to use the same submission key.",
        );
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
  };
}
