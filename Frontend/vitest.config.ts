import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    restoreMocks: true,
    clearMocks: true,
    env: {
      VITE_MAPBOX_ACCESS_TOKEN: "pk.unit-test.signature",
      VITE_API_BASE_URL: "https://warmbridge.test",
      VITE_COGNITO_USER_POOL_ID: "ap-south-1_TestPool",
      VITE_COGNITO_USER_POOL_CLIENT_ID: "testclient123",
    },
  },
});
