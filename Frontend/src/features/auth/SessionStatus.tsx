import { ShieldAlert, WifiOff } from "lucide-react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { Button } from "../../components/ui/Button";
import { Brand } from "../../components/shared/Brand";
import { LoadingIndicator } from "../../components/shared/LoadingIndicator";
import { StatePanel } from "../../components/shared/StatePanel";
import { logOut, restoreSession } from "./session";

export function SessionStatus() {
  const { status, message } = useAppSelector((state) => state.session);
  const dispatch = useAppDispatch();
  const pending = ["idle", "checking", "signingIn", "signingOut"].includes(
    status,
  );
  return (
    <main
      className="flex min-h-svh flex-col items-center justify-center gap-8 px-4 py-8 sm:px-6"
      id="main-content"
    >
      <Brand />
      <StatePanel
        pending={pending}
        icon={
          pending ? (
            <LoadingIndicator className="size-6" />
          ) : status === "unavailable" ? (
            <WifiOff className="size-6" aria-hidden="true" />
          ) : (
            <ShieldAlert className="size-6" aria-hidden="true" />
          )
        }
        title={
          pending
            ? status === "signingOut"
              ? "Signing you out"
              : "Checking your session"
            : status === "forbidden"
              ? "Account access unavailable"
              : status === "signOutFailed"
                ? "Please retry sign-out"
                : "Connection interrupted"
        }
      >
        <p
          className="text-base/6 text-muted-foreground lg:text-sm/5.5"
          role={pending ? "status" : "alert"}
        >
          {pending
            ? "One moment while we securely check your account."
            : message}
        </p>
        {!pending && (
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {status === "unavailable" && (
              <Button onClick={() => void dispatch(restoreSession())}>
                Try again
              </Button>
            )}
            <Button variant="secondary" onClick={() => void dispatch(logOut())}>
              {status === "signOutFailed"
                ? "Retry sign-out"
                : "Return to sign in"}
            </Button>
          </div>
        )}
      </StatePanel>
    </main>
  );
}
