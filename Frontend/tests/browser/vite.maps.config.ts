import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "aws-amplify/auth": fileURLToPath(
        new URL("./mock-auth.ts", import.meta.url),
      ),
      "aws-amplify/utils": fileURLToPath(
        new URL("./mock-hub.ts", import.meta.url),
      ),
    },
  },
  define: {
    "import.meta.env.VITE_API_BASE_URL": JSON.stringify(
      "https://warmbridge.test",
    ),
    "import.meta.env.VITE_COGNITO_USER_POOL_ID": JSON.stringify(
      "ap-south-1_TestPool",
    ),
    "import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID":
      JSON.stringify("testclient123"),
  },
  server: { host: "127.0.0.1", port: 5178, strictPort: true, hmr: false },
});
