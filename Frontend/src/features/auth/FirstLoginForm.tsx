import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import AuthLayout from "../../layouts/AuthLayout";
import { Input } from "../../components/ui/Input";
import { Label } from "../../components/ui/Label";
import { Button } from "../../components/ui/Button";
import { FormAlert } from "../../components/shared/FormFeedback";
import { registrationPasswordSchema } from "./registration";
import { completeFirstLogin, logOut } from "./session";

const schema = z
  .object({ password: registrationPasswordSchema, confirmation: z.string() })
  .refine((value) => value.password === value.confirmation, {
    path: ["confirmation"],
    message: "Passwords do not match.",
  });

export function FirstLoginForm() {
  const dispatch = useAppDispatch();
  const message = useAppSelector((state) => state.session.message);
  const [pending, setPending] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <AuthLayout
      title="Choose your new password"
      description="Replace your temporary password to finish signing in."
    >
      <form
        className="mt-8 space-y-5"
        onSubmit={handleSubmit(async ({ password }) => {
          setPending(true);
          try {
            await dispatch(completeFirstLogin(password));
          } finally {
            reset();
            setPending(false);
          }
        })}
      >
        {message && <FormAlert>{message}</FormAlert>}
        <p className="text-sm text-muted-foreground">
          Use at least 12 characters, with uppercase, lowercase, a number and a
          symbol.
        </p>
        <div>
          <Label htmlFor="new-password">New password</Label>
          <Input
            {...register("password")}
            id="new-password"
            type="password"
            autoComplete="new-password"
            disabled={pending}
            aria-invalid={Boolean(errors.password)}
          />
          {errors.password && <p role="alert">{errors.password.message}</p>}
        </div>
        <div>
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            {...register("confirmation")}
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            disabled={pending}
            aria-invalid={Boolean(errors.confirmation)}
          />
          {errors.confirmation && (
            <p role="alert">{errors.confirmation.message}</p>
          )}
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Updating password..." : "Set password and sign in"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => void dispatch(logOut())}
        >
          Cancel
        </Button>
      </form>
    </AuthLayout>
  );
}
