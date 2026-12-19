import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  cacheDir: process.env.MAPBOX_LIVE_SMOKE
    ? "node_modules/.vite-mapbox-live"
    : "node_modules/.vite",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      ...(process.env.MAPBOX_LIVE_SMOKE
        ? []
        : [
            {
              find: /^mapbox-gl$/,
              replacement: fileURLToPath(
                new URL("./mapbox-observer.ts", import.meta.url),
              ),
            },
          ]),
      {
        find: "aws-amplify/auth",
        replacement: fileURLToPath(new URL("./mock-auth.ts", import.meta.url)),
      },
      {
        find: "aws-amplify/utils",
        replacement: fileURLToPath(new URL("./mock-hub.ts", import.meta.url)),
      },
    ],
  },
  define: {
    ...(process.env.MAPBOX_LIVE_SMOKE
      ? {}
      : {
          "import.meta.env.VITE_MAPBOX_ACCESS_TOKEN": JSON.stringify(
            "pk.browser-fixture.signature",
          ),
        }),
    "import.meta.env.VITE_API_BASE_URL": JSON.stringify(
      "https://warmbridge.test",
    ),
    "import.meta.env.VITE_COGNITO_USER_POOL_ID": JSON.stringify(
      "ap-south-1_TestPool",
    ),
    "import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID":
      JSON.stringify("testclient123"),
  },
  server: {
    forwardConsole: false,
    host: "127.0.0.1",
    port: 5178,
    strictPort: true,
    hmr: false,
  },
});
