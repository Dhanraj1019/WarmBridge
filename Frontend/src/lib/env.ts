import { z } from "zod";

export const environmentSchema = z.object({
  VITE_API_BASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  }),
  VITE_COGNITO_USER_POOL_ID: z.string().regex(/^[a-z0-9-]+_[A-Za-z0-9]+$/),
  VITE_COGNITO_USER_POOL_CLIENT_ID: z.string().regex(/^[a-z0-9]{1,128}$/),
});

// Read only active application settings; do not bundle unused provider tokens.
export const environment = environmentSchema.safeParse({
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
  VITE_COGNITO_USER_POOL_ID: import.meta.env.VITE_COGNITO_USER_POOL_ID,
  VITE_COGNITO_USER_POOL_CLIENT_ID: import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID,
});

export function getEnvironment() {
  if (!environment.success)
    throw new Error("Public application configuration is incomplete.");
  return environment.data;
}
