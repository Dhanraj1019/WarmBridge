import { useState } from "react";
import { MapPanel } from "./MapPanel";
import { useGetOrganizationsQuery } from "./api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { useMapCampaign } from "./useMapCampaign";
export function OrganizationOverview() {
  const campaignId = useMapCampaign();
  const [pages, setPages] = useState<string[]>([]),
    [selected, setSelected] = useState<string>();
  const query = useGetOrganizationsQuery(
    { limit: 25, cursor: pages.at(-1) },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  return (
    <section className="mt-6" aria-label="Organization locations">
      <p className="text-sm/6 text-muted-foreground">
        Browse locations on this page. Refresh to see location changes.
      </p>
      {query.isFetching ? (
        <p role="status">Loading organization locations...</p>
      ) : query.isError ? (
        <Card>
          <p role="alert">Organization locations could not be loaded.</p>
        </Card>
      ) : (
        <MapPanel
          title="Organization map"
          campaignId={campaignId}
          locations={query.currentData?.data ?? []}
          selectedLocation={selected}
          onLocationSelect={setSelected}
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!pages.length || query.isFetching}
          onClick={() => {
            setSelected(undefined);
            setPages(pages.slice(0, -1));
          }}
        >
          Previous organizations
        </Button>
        <Button
          variant="secondary"
          disabled={!query.currentData?.meta.nextCursor || query.isFetching}
          onClick={() => {
            setSelected(undefined);
            setPages([...pages, query.currentData!.meta.nextCursor!]);
          }}
        >
          Next organizations
        </Button>
        <Button variant="quiet" onClick={() => void query.refetch()}>
          Refresh locations
        </Button>
      </div>
    </section>
  );
}
