import { z } from "zod";

export const registrationEmailSchema = z
  .string()
  .trim()
  .max(128, "Use an email address of at most 128 characters.")
  .pipe(z.email("Enter a valid email address."));
const symbols =
  "^$*.[]{}()?\"!@#%&/\\,><':;|_~" + String.fromCharCode(96) + "=+-";
// Mirrors template.yaml: minimum 12, upper/lowercase, number, symbol; Cognito's max is 256.
export const registrationPasswordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(256, "Use at most 256 characters.")
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[0-9]/, "Include a number.")
  .refine(
    (value) => [...value].some((character) => symbols.includes(character)),
    "Include a symbol, such as ! or #.",
  )
  .refine(
    (value) => value === value.trim(),
    "Do not start or end with a space.",
  );
export const signupSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Enter at least 2 characters.")
      .max(100, "Use at most 100 characters.")
      .refine(
        (value) => !/\p{Cc}/u.test(value),
        "Enter your name without control characters.",
      ),
    email: registrationEmailSchema,
    password: registrationPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your password."),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });
export type SignupFields = z.infer<typeof signupSchema>;
export const verificationSchema = z.object({
  email: registrationEmailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});
export type VerificationFields = z.infer<typeof verificationSchema>;
const routeStateSchema = z.object({
  email: registrationEmailSchema.optional(),
  codeSentAt: z.number().finite().optional(),
  notice: z.enum(["verified", "registered"]).optional(),
});
export function registrationRouteState(state: unknown) {
  return routeStateSchema.safeParse(state).data;
}
export function maskedEmail(email: string) {
  const parsed = registrationEmailSchema.safeParse(email);
  if (!parsed.success) return "your email address";
  const [local, domain] = parsed.data.split("@");
  return `${local?.slice(0, 1)}***@${domain?.slice(0, 1)}***`;
}
export function registrationError(
  error: unknown,
  operation: "signup" | "confirm" | "resend",
) {
  const name = error instanceof Error ? error.name : "";
  if (operation === "signup" && name === "LimitExceededException")
    return "Registration may be pending email verification. Please wait, then use Verify email to request a code.";
  if (["NetworkError", "TimeoutError", "TypeError"].includes(name))
    return "We couldn’t connect. Check your connection and try again.";
  if (
    [
      "TooManyRequestsException",
      "LimitExceededException",
      "TooManyFailedAttemptsException",
    ].includes(name)
  )
    return "Too many requests. Please wait a moment and try again.";
  if (operation === "confirm") {
    if (name === "CodeMismatchException")
      return "That code is not valid. Check the code and try again.";
    if (name === "ExpiredCodeException")
      return "That code has expired. Request a new code and try again.";
    if (
      [
        "UserLambdaValidationException",
        "UnexpectedLambdaException",
        "InvalidLambdaResponseException",
      ].includes(name)
    )
      return "Email confirmation may have completed, but account setup could not be finished. Try signing in. If account access is unavailable, contact your campaign coordinator.";
    return "We couldn’t complete confirmation. If you have already verified your email, sign in. Otherwise, check your details or contact your campaign coordinator.";
  }
  if (operation === "signup" && name === "InvalidPasswordException")
    return "That password does not meet the account policy. Review the requirements and try again.";
  if (name === "CodeDeliveryFailureException")
    return "We couldn’t deliver the verification email. Please wait and request a new code, or contact your campaign coordinator.";
  return operation === "signup"
    ? "We couldn’t start registration. If you already have an account, sign in or verify your email. Otherwise, try again later."
    : "We couldn’t resend a code. If you have already verified your email, sign in. Otherwise, wait a moment and try again.";
}
