import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { getProfileBySub } from "../repositories/profile.repository.js";
import type { Actor, Role, UserProfile } from "../types/profile.js";
import { forbidden, unauthorized } from "../utils/errors.js";

function toActor(profile: UserProfile): Actor {
  const fields = {
    userId: profile.userId,
    displayName: profile.displayName,
    campaignId: profile.campaignId,
    active: profile.active,
  };
  if (profile.role === "CENTRE_MANAGER" || profile.role === "SHELTER_MANAGER") {
    return {
      ...fields,
      role: profile.role,
      organizationId: profile.organizationId,
    };
  }
  return { ...fields, role: profile.role };
}

export async function authenticate(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<Actor> {
  // Only API Gateway's verified context is trusted; never decode caller headers.
  const claims = event.requestContext.authorizer?.jwt?.claims;
  const sub = claims?.sub;
  if (
    claims?.token_use !== "access" ||
    typeof sub !== "string" ||
    sub.trim().length === 0
  ) {
    throw unauthorized();
  }

  const profile = await getProfileBySub(sub);
  if (!profile || !profile.active) throw forbidden();
  return toActor(profile);
}

export function requireRole(actor: Actor, allowedRoles: readonly Role[]): void {
  if (!allowedRoles.includes(actor.role)) throw forbidden();
}
