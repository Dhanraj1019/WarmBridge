import type { AllocationProposal } from "./contracts";
import { LocationDetails } from "../locations/LocationDetails";
import { straightLineDistance } from "../locations/location";
export function ProposalLocations({
  proposal,
}: {
  proposal: AllocationProposal;
}) {
  return (
    <div className="mt-4 space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <LocationDetails location={proposal.centre} label="Collection centre" />
        <LocationDetails
          location={proposal.shelter}
          label="Destination shelter"
        />
      </div>
      <p className="text-sm/6">
        Read-only proposal. Inventory has not been reserved and no volunteer is
        assigned. {straightLineDistance(proposal.distanceKm)}. Urgency:{" "}
        {proposal.urgency}.
      </p>
      <p className="text-sm/6 text-muted-foreground">{proposal.reason}</p>
    </div>
  );
}
