import type { Organization } from "../schemas/organization.js";

/** Third-party disclosure requires authoritative, reviewed PUBLIC manual data. */
export function externalNavigationEligible(org: Organization): boolean {
  const paired =
    org.latitude !== undefined && org.longitude !== undefined &&
    Number.isFinite(org.latitude) && Math.abs(org.latitude) <= 90 &&
    Number.isFinite(org.longitude) && Math.abs(org.longitude) <= 180;
  const address =
    org.latitude === undefined && org.longitude === undefined &&
    !!org.publicAddress.trim() &&
    !Array.from(org.publicAddress).some(character =>
      character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    );
  return org.locationPrivacy === "PUBLIC" && org.locationSource === "MANUAL" &&
    !!org.locationReviewedBy?.trim() && !!org.locationReviewedAt &&
    Number.isFinite(Date.parse(org.locationReviewedAt)) && (paired || address);
}
