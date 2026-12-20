import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowRight,
  Building2,
  Check,
  Gift,
  HeartHandshake,
  House,
  ShieldCheck,
} from "lucide-react";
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
import { demoAccounts } from "../features/auth/demoAccounts";

const demoAccountIcons = {
  DONOR: Gift,
  CENTRE_MANAGER: Building2,
  SHELTER_MANAGER: House,
  VOLUNTEER: HeartHandshake,
  ADMIN: ShieldCheck,
};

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
    reset,
    setFocus,
    control,
    formState: { errors, isSubmitting },
  } = useForm<LoginFields>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const email = useWatch({ control, name: "email" });
  const selectedDemoAccount = demoAccounts.find(
    (account) => account.email === email,
  );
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
            resetField("password", { defaultValue: "" });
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
      <section
        className="mt-8 border-t border-border pt-6"
        aria-labelledby="demo-accounts-title"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="demo-accounts-title"
            className="text-sm font-semibold text-foreground"
          >
            Try a demo account
          </h2>
          <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-hover">
            Explore all five roles
          </span>
        </div>
        <p className="mt-2 text-sm/5 text-muted-foreground">
          Select a workspace to fill the form, then choose Sign in.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {demoAccounts.map((account) => {
            const Icon = demoAccountIcons[account.role];
            const selected = selectedDemoAccount?.role === account.role;
            return (
              <Button
                key={account.role}
                variant="secondary"
                disabled={pending}
                aria-label={`Use ${roleDetails[account.role].label} demo account`}
                aria-pressed={selected}
                className={`relative h-auto min-h-22 items-start justify-start gap-2.5 px-3 py-3 text-left lg:h-auto ${account.role === "ADMIN" ? "col-span-2" : ""} ${selected ? "border-primary bg-secondary ring-1 ring-primary" : ""}`}
                onClick={() => {
                  reset({
                    email: account.email,
                    password: account.password,
                  });
                  setVisible(false);
                  setFocus("email");
                }}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-glacier">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span className="min-w-0 pr-1">
                  <span className="block text-xs/5 font-semibold sm:text-sm/5">
                    {roleDetails[account.role].label}
                  </span>
                  <span className="mt-0.5 block text-xs/4 font-normal text-muted-foreground">
                    {account.description}
                  </span>
                </span>
                {selected && (
                  <Check
                    size={13}
                    className="absolute top-1.5 right-1.5 text-primary"
                    aria-hidden="true"
                  />
                )}
              </Button>
            );
          })}
        </div>
        <p role="status" className="mt-3 text-xs/5 text-muted-foreground">
          {selectedDemoAccount
            ? `${roleDetails[selectedDemoAccount.role].label} account selected. Review the details above and choose Sign in.`
            : "Demo accounts let you explore each workspace."}
        </p>
      </section>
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
