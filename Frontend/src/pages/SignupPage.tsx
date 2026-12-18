import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signUp } from "aws-amplify/auth";
import { ArrowRight } from "lucide-react";
import AuthLayout from "../layouts/AuthLayout";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { PasswordInput } from "../components/shared/PasswordInput";
import { FieldError, FormAlert } from "../components/shared/FormFeedback";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
import {
  signupSchema,
  registrationError,
  type SignupFields,
} from "../features/auth/registration";

export default function SignupPage() {
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [visible, setVisible] = useState({
    password: false,
    confirmation: false,
  });
  const {
    register,
    handleSubmit,
    setError,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<SignupFields>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });
  return (
    <AuthLayout
      title="Create your donor account"
      description="Join WarmBridge as a donor. Verify your email to get started."
    >
      <form
        noValidate
        className="mt-6 space-y-4"
        aria-busy={isSubmitting}
        onSubmit={(event) =>
          void handleSubmit(async (values) => {
            if (inFlight.current) return;
            inFlight.current = true;
            try {
              const result = await signUp({
                username: values.email,
                password: values.password,
                options: {
                  userAttributes: {
                    email: values.email,
                    name: values.fullName,
                  },
                  autoSignIn: false,
                },
              });
              if (result.nextStep.signUpStep === "CONFIRM_SIGN_UP")
                navigate("/verify-email", {
                  state: { email: values.email, codeSentAt: Date.now() },
                  replace: true,
                });
              else if (
                result.isSignUpComplete &&
                result.nextStep.signUpStep === "DONE"
              )
                navigate("/login", {
                  state: { notice: "registered" },
                  replace: true,
                });
              else
                setError("root", {
                  message:
                    "Registration needs another step. Contact your campaign coordinator before continuing.",
                });
            } catch (error) {
              setError("root", { message: registrationError(error, "signup") });
            } finally {
              resetField("password");
              resetField("confirmPassword");
              setVisible({ password: false, confirmation: false });
              inFlight.current = false;
            }
          })(event)
        }
      >
        {errors.root?.message && <FormAlert>{errors.root.message}</FormAlert>}
        <div>
          <Label htmlFor="fullName">Full name</Label>
          <Input
            {...register("fullName")}
            id="fullName"
            autoComplete="name"
            maxLength={100}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "fullName-error" : undefined}
          />
          {errors.fullName && (
            <FieldError id="fullName-error">
              {errors.fullName.message}
            </FieldError>
          )}
        </div>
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
            disabled={isSubmitting}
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
            autoComplete="new-password"
            visible={visible.password}
            onVisibilityChange={() =>
              setVisible({ ...visible, password: !visible.password })
            }
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={
              errors.password ? "password-help password-error" : "password-help"
            }
          />
          <p
            id="password-help"
            className="mt-2 text-xs/4.5 text-muted-foreground"
          >
            Use 12–256 characters, with uppercase and lowercase letters, a
            number and a symbol.
          </p>
          {errors.password && (
            <FieldError id="password-error">
              {errors.password.message}
            </FieldError>
          )}
        </div>
        <div>
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <PasswordInput
            {...register("confirmPassword")}
            id="confirmPassword"
            autoComplete="new-password"
            toggleName="confirm password"
            visible={visible.confirmation}
            onVisibilityChange={() =>
              setVisible({ ...visible, confirmation: !visible.confirmation })
            }
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.confirmPassword)}
            aria-describedby={
              errors.confirmPassword ? "confirmPassword-error" : undefined
            }
          />
          {errors.confirmPassword && (
            <FieldError id="confirmPassword-error">
              {errors.confirmPassword.message}
            </FieldError>
          )}
        </div>
        <Button
          type="submit"
          className="w-full justify-between"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <LoadingIndicator className="size-4" />
              Creating account…
            </>
          ) : (
            <>
              Create donor account
              <ArrowRight size={18} aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
      <div className="mt-6 space-y-3 text-center text-sm/5">
        <p className="text-muted-foreground">
          Already have an account?{" "}
          <Link
            className="inline-flex min-h-11 items-center font-medium text-foreground underline"
            to="/login"
          >
            Sign in
          </Link>
        </p>
        <Link
          className="inline-flex min-h-11 items-center font-medium underline"
          to="/verify-email"
        >
          Verify email
        </Link>
      </div>
    </AuthLayout>
  );
}
