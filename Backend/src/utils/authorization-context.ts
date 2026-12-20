import type { Actor, UserProfile } from "../types/profile.js";
import { forbidden } from "./errors.js";

// Non-enumerable, server-only request context: never becomes part of /me JSON.
export const authenticatedEpoch = Symbol("authenticatedAuthorizationEpoch");
export function bindAuthorizationEpoch<T extends object>(
  actor: T,
  epoch: number,
): T {
  Object.defineProperty(actor, authenticatedEpoch, { value: epoch });
  return actor;
}
export function assertActorEpoch(actor: Actor, profile: UserProfile): void {
  if ((actor[authenticatedEpoch] ?? 0) !== (profile.authorizationEpoch ?? 0))
    throw forbidden();
}
