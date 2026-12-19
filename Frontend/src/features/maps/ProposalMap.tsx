import { MapPanel } from "./MapPanel";
import { straightLineDistance } from "./location";
import type { AllocationProposal } from "../allocations/contracts";
import { useMapCampaign } from "./useMapCampaign";
export function ProposalMap({ proposal }: { proposal: AllocationProposal }) {
  const campaignId = useMapCampaign();
  return (
    <div className="mt-4 space-y-3">
      <MapPanel
        title="Proposed allocation connection"
        campaignId={campaignId}
        locations={
          proposal.centre && proposal.shelter
            ? [
                { ...proposal.centre, type: "CENTRE" },
                { ...proposal.shelter, type: "SHELTER" },
              ]
            : []
        }
        connections={[
          {
            id: "proposal",
            sourceId: proposal.centreId,
            destinationId: proposal.shelterId,
            state: "AVAILABLE",
          },
        ]}
      />
      <p className="text-sm/6">
        Read-only proposal. Inventory has not been reserved and no volunteer is
        assigned. {straightLineDistance(proposal.distanceKm)}. Urgency:{" "}
        {proposal.urgency}.
      </p>
      <p className="text-sm/6 text-muted-foreground">{proposal.reason}</p>
    </div>
  );
}
