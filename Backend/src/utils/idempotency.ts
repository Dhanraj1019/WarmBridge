import { z } from "zod";
import { hash } from "./cursor.js";
export const idempotencyKeySchema = z.uuid();
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export const requestHash = (body: unknown) => hash(canonicalJson(body));
export const routeHash = (
  campaignId: string,
  method: string,
  route: string,
  target?: string,
) => requestHash({ campaignId, method, route, target: target ?? null });
