import { z } from "zod";
import {
  targetSchema,
  digestSchema,
  text,
  hash,
  newId,
  requireSafe,
  same,
  type Target,
} from "./contracts.js";
export const integrationCases = [
  "BOOTSTRAP_INTERRUPTION_REPLAY",
  "INCOMPLETE_COVERAGE",
  "IAM_AND_JWT_ROUTES",
  "ATOMIC_ROLLBACK",
  "RACE_PLEDGE_ALLOCATION",
  "RACE_CLAIM_PICKUP_VERIFICATION",
  "CROSS_ORGANIZATION_SCOPES",
  "RACE_PROVISIONING",
  "ALL_BLOCKERS_AND_LAST_MANAGER",
  "COMBINED_LOCAL_DISABLE",
  "PARTIAL_AND_ZERO_RECEIPTS",
  "PROVIDER_AMBIGUITY_RECOVERY",
  "STALE_TOKEN_AND_EPOCH",
  "PAGINATION_AND_DEADLINE",
  "IDEMPOTENCY_REPLAY",
  "PROVISIONING_FIRST_LOGIN",
  "ROLLBACK_ENFORCED_DARK",
] as const;
export const integrationPlanSchema = z.strictObject({
  format: z.literal(1),
  id: z.uuid(),
  target: targetSchema,
  approvalReference: z.uuid(),
  isolated: z.literal(true),
  releaseHash: digestSchema,
  fixturePrefix: z.string().regex(/^it-[a-f0-9-]{36}-$/),
  cases: z.array(z.enum(integrationCases)).length(integrationCases.length),
  budgets: z.strictObject({
    maxWrites: z.number().int().positive().max(1000),
    maxProviderMutations: z.number().int().nonnegative().max(30),
    maxSeconds: z.number().int().positive().max(1800),
  }),
  retentionOwner: text,
  cleanup: z.literal("REVIEW_REQUIRED_NO_AUTOMATIC_DELETE"),
});
export type IntegrationPlan = z.infer<typeof integrationPlanSchema>;
export function prepareIntegration(
  input: Omit<
    IntegrationPlan,
    "format" | "id" | "fixturePrefix" | "cases" | "cleanup"
  >,
) {
  const id = newId();
  return integrationPlanSchema.parse({
    ...input,
    format: 1,
    id,
    fixturePrefix: `it-${id}-`,
    cases: [...integrationCases],
    cleanup: "REVIEW_REQUIRED_NO_AUTOMATIC_DELETE",
  });
}
/** A transport-injected harness contract, not a claim of completed AWS certification. */
export async function runPreparedIntegration(
  raw: unknown,
  target: Target,
  execute: (
    scenario: (typeof integrationCases)[number],
    plan: IntegrationPlan,
  ) => Promise<{
    passed: boolean;
    writes: number;
    providerMutations: number;
    seconds: number;
  }>,
) {
  const plan = integrationPlanSchema.parse(raw);
  requireSafe(
    same(plan.target, target) &&
      new Set(plan.cases).size === integrationCases.length,
    "INTEGRATION_TARGET_OR_CASES",
  );
  let writes = 0,
    providerMutations = 0,
    seconds = 0;
  const results = [];
  for (const scenario of plan.cases) {
    const result = await execute(scenario, plan);
    requireSafe(
      [result.writes, result.providerMutations, result.seconds].every(
        (n) => Number.isFinite(n) && n >= 0,
      ),
      "INVALID_INTEGRATION_ACCOUNTING",
    );
    writes += result.writes;
    providerMutations += result.providerMutations;
    seconds += result.seconds;
    requireSafe(
      writes <= plan.budgets.maxWrites &&
        providerMutations <= plan.budgets.maxProviderMutations &&
        seconds <= plan.budgets.maxSeconds,
      "INTEGRATION_BUDGET_EXCEEDED",
    );
    results.push({ scenario, ...result });
    requireSafe(result.passed, "INTEGRATION_CASE_FAILED");
  }
  return {
    planHash: hash(plan),
    certification: "TRANSPORT_RESULTS_ONLY",
    results,
  };
}
