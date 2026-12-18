import { z } from "zod";

const environmentSchema = z.object({
  TABLE_NAME: z.string().trim().min(1),
  CAMPAIGN_ID: z.string().trim().min(1),
});

// Validate on use so configuration failures follow the handler's safe 500 path.
export function getEnvironment() {
  return environmentSchema.parse(process.env);
}
