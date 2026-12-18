import { createHash } from "node:crypto";
import { z } from "zod";
import { domainIdSchema } from "../schemas/donation.js";
import { HttpError } from "./errors.js";

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const cursorSchema = z.strictObject({
  v: z.literal(1),
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  after: domainIdSchema,
});
export function decodeCursor(
  cursor: string | undefined,
  scope: string,
  sortKeySchema: z.ZodType<string> = domainIdSchema,
): string | undefined {
  if (cursor === undefined) return undefined;
  try {
    if (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw Error();
    const decoded = Buffer.from(cursor, "base64url");
    if (decoded.toString("base64url") !== cursor) throw Error();
    const value = cursorSchema
      .extend({ after: sortKeySchema })
      .parse(JSON.parse(decoded.toString("utf8")));
    if (value.scope !== scope) throw Error();
    return value.after;
  } catch {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "The pagination cursor is invalid for this view.",
    );
  }
}
export function encodeCursor(
  after: string,
  scope: string,
  sortKeySchema: z.ZodType<string> = domainIdSchema,
) {
  return Buffer.from(
    JSON.stringify(
      cursorSchema
        .extend({ after: sortKeySchema })
        .parse({ v: 1, after, scope }),
    ),
  ).toString("base64url");
}
