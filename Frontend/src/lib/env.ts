import { environmentSchema } from "./environment-schema";
export { environmentSchema } from "./environment-schema";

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
