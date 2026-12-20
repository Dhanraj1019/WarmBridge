import { defineConfig, mergeConfig } from "vite";
import base from "./vite.locations.config";
// Synthetic harness only. Production defaults and .env.local are untouched.
export default mergeConfig(
  base,
  defineConfig({
    define: {
      "import.meta.env.VITE_ADMIN_LIFECYCLE_ENABLED": JSON.stringify("true"),
    },
    server: { port: 5179 },
  }),
);
