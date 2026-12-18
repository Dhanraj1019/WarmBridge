import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { confirmSignUp, resendSignUpCode } from "aws-amplify/auth";
import AuthLayout from "../layouts/AuthLayout";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { FieldError, FormAlert } from "../components/shared/FormFeedback";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
import {
  maskedEmail,
  registrationError,
  registrationRouteState,
  verificationSchema,
  type VerificationFields,
} from "../features/auth/registration";

export default function VerifyEmailPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const initial = registrationRouteState(state);
  const inFlight = useRef(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState("");
  const [until, setUntil] = useState(() =>
    initial?.codeSentAt ? Math.min(initial.codeSentAt, Date.now()) + 60000 : 0,
  );
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  const {
    register,
    handleSubmit,
    control,
    getValues,
    trigger,
    setError,
    clearErrors,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<VerificationFields>({
    resolver: zodResolver(verificationSchema),
    defaultValues: { email: initial?.email ?? "", code: "" },
  });
  const email = useWatch({ control, name: "email" });
  const pending = isSubmitting || resending;
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= until) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  const resend = async () => {
    if (inFlight.current || remaining > 0) return;
    inFlight.current = true;
    if (!(await trigger("email", { shouldFocus: true }))) {
      inFlight.current = false;
      return;
    }
    setResending(true);
    clearErrors("root");
    setMessage("");
    const started = Date.now();
    setNow(started);
    setUntil(started + 60000);
    try {
      await resendSignUpCode({ username: getValues("email").trim() });
      resetField("code");
      setMessage(
        "A new verification code was requested. Check your inbox and spam folder.",
      );
    } catch (error) {
      setError("root", { message: registrationError(error, "resend") });
    } finally {
      inFlight.current = false;
      setResending(false);
    }
  };
  return (
    <AuthLayout
      title="Verify your email"
      description={`Enter the verification code for ${maskedEmail(email)}.`}
    >
      <form
        noValidate
        className="mt-8 space-y-5"
        aria-busy={pending}
        onSubmit={(event) =>
          void handleSubmit(async (values) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setMessage("");
            try {
              const result = await confirmSignUp({
                username: values.email,
                confirmationCode: values.code,
              });
              if (
                result.isSignUpComplete &&
                result.nextStep.signUpStep === "DONE"
              )
                navigate("/login", {
                  replace: true,
                  state: { notice: "verified" },
                });
              else
                setError("root", {
                  message:
                    "Confirmation has not completed. Follow the email instructions or contact your campaign coordinator.",
                });
            } catch (error) {
              setError("root", {
                message: registrationError(error, "confirm"),
              });
            } finally {
              resetField("code");
              inFlight.current = false;
            }
          })(event)
        }
      >
        {errors.root?.message && <FormAlert>{errors.root.message}</FormAlert>}
        {message && (
          <p
            role="status"
            className="rounded-md border border-border bg-info-bg p-3 text-sm/5 text-info"
          >
            {message}
          </p>
        )}
        <div>
          <Label htmlFor="email">Email address</Label>
          <Input
            {...register("email")}
            id="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            disabled={pending}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
          {errors.email && (
            <FieldError id="email-error">{errors.email.message}</FieldError>
          )}
        </div>
        <div>
          <Label htmlFor="code">Verification code</Label>
          <Input
            {...register("code")}
            id="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            spellCheck={false}
            disabled={pending}
            aria-invalid={Boolean(errors.code)}
            aria-describedby={errors.code ? "code-error" : "code-help"}
          />
          <p className="mt-2 text-xs/4.5 text-muted-foreground" id="code-help">
            Enter the 6-digit code from your verification email.
          </p>
          {errors.code && (
            <FieldError id="code-error">{errors.code.message}</FieldError>
          )}
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {isSubmitting ? (
            <>
              <LoadingIndicator className="size-4" />
              Verifying…
            </>
          ) : (
            "Verify email"
          )}
        </Button>
      </form>
      <div className="mt-4 grid gap-3 text-center">
        <Button
          variant="secondary"
          className="w-full"
          disabled={pending || remaining > 0}
          onClick={() => void resend()}
        >
          {resending ? (
            <>
              <LoadingIndicator className="size-4" />
              Resending…
            </>
          ) : remaining > 0 ? (
            `Resend code in ${remaining}s`
          ) : (
            "Resend code"
          )}
        </Button>
        <p className="text-xs/4.5 text-muted-foreground">
          Already verified? Sign in. If your account is unavailable, contact
          your campaign coordinator.
        </p>
        <Link
          className="inline-flex min-h-11 items-center justify-center text-sm/5 font-medium underline"
          to="/login"
        >
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
