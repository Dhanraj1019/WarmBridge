import { environmentSchema } from "../src/lib/environment-schema.ts";

// Names only on failure. Never echo environment values or provider credentials.
const result = environmentSchema.safeParse(process.env);
if (!result.success || !process.env.VITE_API_BASE_URL?.startsWith("https://")) {
  console.error(
    "Release requires valid VITE_API_BASE_URL (HTTPS), VITE_COGNITO_USER_POOL_ID and VITE_COGNITO_USER_POOL_CLIENT_ID.",
  );
  process.exitCode = 1;
}
if (process.env.VITE_MAPBOX_ACCESS_TOKEN) {
  console.error(
    "Remove unused VITE_MAPBOX_ACCESS_TOKEN from the hosting environment before release.",
  );
  process.exitCode = 1;
}
