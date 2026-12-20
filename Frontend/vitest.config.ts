import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    // Each worker loads a full React/JSDOM app. Bound CPU/memory contention
    // on developer and CI hosts while retaining the default test timeouts.
    maxWorkers: 2,
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    restoreMocks: true,
    clearMocks: true,
    env: {
      VITE_API_BASE_URL: "https://warmbridge.test",
      VITE_COGNITO_USER_POOL_ID: "ap-south-1_TestPool",
      VITE_COGNITO_USER_POOL_CLIENT_ID: "testclient123",
    },
  },
});
