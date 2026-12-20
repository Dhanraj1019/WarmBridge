import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { getProfileBySub } from "../repositories/profile.repository.js";
import type { Actor, Role, UserProfile } from "../types/profile.js";
import { bindAuthorizationEpoch } from "../utils/authorization-context.js";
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
  if (profile.tokensValidAfter !== undefined) {
    const issued = verifiedTimestamp(claims?.iat);
    const authenticated = verifiedTimestamp(claims?.auth_time);
    if (
      issued === null ||
      authenticated === null ||
      issued < profile.tokensValidAfter ||
      authenticated < profile.tokensValidAfter ||
      authenticated > issued
    )
      throw forbidden();
  }
  return bindAuthorizationEpoch(
    toActor(profile),
    profile.authorizationEpoch ?? 0,
  );
}

function verifiedTimestamp(value: unknown): number | null {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value))
  )
    return null;
  const number = Number(value);
  return Number.isSafeInteger(number) &&
    number >= 0 &&
    number <= Math.floor(Date.now() / 1000)
    ? number
    : null;
}

export function requireRole(actor: Actor, allowedRoles: readonly Role[]): void {
  if (!allowedRoles.includes(actor.role)) throw forbidden();
}
