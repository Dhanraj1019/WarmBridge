import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const publicEnvironment = {
  VITE_API_BASE_URL: "https://api.synthetic.example",
  VITE_COGNITO_USER_POOL_ID: "ap-south-1_SyntheticPool",
  VITE_COGNITO_USER_POOL_CLIENT_ID: "syntheticclient123",
};
function validate(overrides: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["scripts/validate-release-env.mjs"], {
    encoding: "utf8",
    env: { ...publicEnvironment, ...overrides },
  });
}
it("accepts the three existing valid public build variables", () => {
  const result = validate();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe("");
});
it("rejects a development origin for a production release", () => {
  const result = validate({ VITE_API_BASE_URL: "http://localhost:5173" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("HTTPS");
});
it("rejects missing configuration and unused provider credentials without echoing values", () => {
  const result = validate({
    VITE_COGNITO_USER_POOL_CLIENT_ID: "",
    VITE_MAPBOX_ACCESS_TOKEN: "synthetic-private-test-value",
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("VITE_COGNITO_USER_POOL_CLIENT_ID");
  expect(result.stderr).toContain("VITE_MAPBOX_ACCESS_TOKEN");
  expect(result.stderr).not.toContain("synthetic-private-test-value");
});
