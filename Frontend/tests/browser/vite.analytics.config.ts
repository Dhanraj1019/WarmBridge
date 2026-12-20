import { defineConfig, mergeConfig } from "vite";
import base from "./vite.locations.config";
export default mergeConfig(
  base,
  defineConfig({
    server: { port: 5180 },
    define: {
      "import.meta.env.VITE_ADMIN_LIFECYCLE_ENABLED": JSON.stringify("false"),
    },
  }),
);
