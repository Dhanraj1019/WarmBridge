import { useState, type FormEvent } from "react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import AuthLayout from "../../layouts/AuthLayout";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Label } from "../../components/ui/Label";
import { FormAlert } from "../../components/shared/FormFeedback";
import { completeTotp, logOut } from "./session";

export function TotpForm() {
  const dispatch = useAppDispatch();
  const message = useAppSelector((state) => state.session.message);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code) || pending) return;
    setPending(true);
    try {
      await dispatch(completeTotp(code));
    } finally {
      setCode("");
      setPending(false);
    }
  }
  return (
    <AuthLayout
      title="Enter your authenticator code"
      description="Use the six-digit code from your registered authenticator app."
    >
      <form className="mt-8 space-y-5" onSubmit={submit}>
        {message && <FormAlert>{message}</FormAlert>}
        <Label htmlFor="totp-code">Authenticator code</Label>
        <Input
          id="totp-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !/^\d{6}$/.test(code)}>
          {pending ? "Verifying..." : "Verify code"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => void dispatch(logOut())}
        >
          Cancel sign-in
        </Button>
      </form>
    </AuthLayout>
  );
}
