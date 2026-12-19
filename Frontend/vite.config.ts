import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const token = loadEnv(
    mode,
    process.cwd(),
    "VITE_MAPBOX_ACCESS_TOKEN",
  ).VITE_MAPBOX_ACCESS_TOKEN;
  // Reject secrets before Vite can inline them into browser assets. Missing or
  // malformed public configuration still uses the local runtime fallback.
  if (token?.trim().startsWith("sk.")) {
    throw new Error(
      "Mapbox browser configuration requires a public pk. token. Secret tokens cannot be bundled.",
    );
  }
  return { plugins: [react(), tailwindcss()] };
});
