import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight } from "lucide-react";
import { useAppDispatch, useAppSelector } from "../app/hooks";
import AuthLayout from "../layouts/AuthLayout";
import { PasswordInput } from "../components/shared/PasswordInput";
import { registrationRouteState } from "../features/auth/registration";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { FieldError, FormAlert } from "../components/shared/FormFeedback";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
import { roleDetails } from "../features/auth/profile";
import { logIn } from "../features/auth/session";
import { SessionStatus } from "../features/auth/SessionStatus";
import { FirstLoginForm } from "../features/auth/FirstLoginForm";

const loginSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
type LoginFields = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { state } = useLocation();
  const notice = registrationRouteState(state)?.notice;
  const session = useAppSelector((state) => state.session);
  const [visible, setVisible] = useState(false);
  const {
    register,
    handleSubmit,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<LoginFields>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const pending = session.status === "signingIn" || isSubmitting;
  if (session.status === "newPasswordRequired") return <FirstLoginForm />;
  if (session.status === "totpRequired") return <TotpForm />;
  if (session.status === "authenticated" && session.profile)
    return <Navigate to={roleDetails[session.profile.role].path} replace />;
  if (!["anonymous", "signingIn"].includes(session.status))
    return <SessionStatus />;
  return (
    <AuthLayout
      title="Sign in to your account"
      description="A warmer tomorrow starts with you."
    >
      {notice && (
        <p
          role="status"
          className="mt-6 rounded-md border border-border bg-success-bg p-3 text-sm/5 text-success"
        >
          {notice === "verified"
            ? "Email verified. Sign in to load your donor account."
            : "Registration completed. Sign in to load your account."}
        </p>
      )}
      <form
        className="mt-8 space-y-5"
        noValidate
        aria-busy={pending}
        onSubmit={handleSubmit(async (values) => {
          try {
            const next = await dispatch(logIn(values));
            if (next === "confirmSignUp")
              navigate("/verify-email", {
                replace: true,
                state: { email: values.email },
              });
          } finally {
            resetField("password");
            setVisible(false);
          }
        })}
      >
        {session.message && <FormAlert>{session.message}</FormAlert>}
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
            placeholder="you@example.com"
            disabled={pending}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
          {errors.email && (
            <FieldError id="email-error">{errors.email.message}</FieldError>
          )}
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            {...register("password")}
            id="password"
            autoComplete="current-password"
            visible={visible}
            onVisibilityChange={() => setVisible(!visible)}
            disabled={pending}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
          />
          {errors.password && (
            <FieldError id="password-error">
              {errors.password.message}
            </FieldError>
          )}
        </div>
        <Button
          type="submit"
          className="w-full justify-between"
          disabled={pending}
        >
          {pending ? (
            <>
              <LoadingIndicator className="size-4" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight size={18} aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm/5 text-muted-foreground">
        New to WarmBridge?{" "}
        <Link
          className="inline-flex min-h-11 items-center font-medium text-foreground underline"
          to="/signup"
        >
          Create a donor account
        </Link>
      </p>
    </AuthLayout>
  );
}
import { TotpForm } from "../features/auth/TotpForm";
