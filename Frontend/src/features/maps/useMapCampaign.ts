import { useAppSelector } from "../../app/hooks";

/** Campaign comes from the authenticated /me profile, never a route parameter. */
export function useMapCampaign() {
  return useAppSelector((state) =>
    state.session.status === "authenticated" && state.session.profile?.active
      ? state.session.profile.campaignId
      : undefined,
  );
}
