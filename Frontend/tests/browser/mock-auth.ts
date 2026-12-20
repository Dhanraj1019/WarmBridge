/** Synthetic local browser harness only. Never imported by the production entry. */
export async function fetchAuthSession() {
  return {
    tokens: {
      accessToken: {
        payload: { sub: "map-test-user" },
        toString: () => "synthetic-local-token",
      },
    },
  };
}
export async function signIn() {
  return { isSignedIn: true };
}
export async function signOut() {}
export async function confirmSignIn() { return { isSignedIn: true, nextStep: { signInStep: "DONE" } }; }
export async function signUp() {}
export async function confirmSignUp() {}
export async function resendSignUpCode() {}
