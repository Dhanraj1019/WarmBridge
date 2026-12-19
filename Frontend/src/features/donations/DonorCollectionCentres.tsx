import { useState } from "react";
import { Link } from "react-router-dom";
import { Warehouse, RefreshCw } from "lucide-react";
import { useGetCollectionCentresQuery } from "./api";
import { PageEntrance } from "../../components/shared/PageEntrance";
import { PageHeader } from "../../components/shared/PageHeader";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { buttonStyles } from "../../components/ui/buttonStyles";
import { MapPanel } from "../maps/MapPanel";
import { Directions } from "../maps/Directions";
import { coordinates, isDemoLocation } from "../maps/location";
import "./donor.css";
export function DonorCollectionCentres() {
  const [selected, setSelected] = useState<string>();
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useGetCollectionCentresQuery({
    limit: 25,
    cursor: cursors.at(-1),
  });
  const centres = query.currentData?.data ?? [];
  const chosen = centres.find((centre) => centre.id === selected) ?? centres[0];
  return (
    <PageEntrance className="donor-workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Collection centres"
          description="Find a collection centre to drop off your donations."
        />
        <Button
          variant="secondary"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Refresh
        </Button>
      </div>
      <div className="mt-5 space-y-4" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <p role="status">Loading collection centres...</p>
        ) : query.isError ? (
          <Card>
            <p role="alert">We couldn't load collection centres.</p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Card>
        ) : (
          <>
            <p className="donor-scope">
              Active collection centres on this page only.
            </p>
            {centres.some(isDemoLocation) && (
              <p className="donor-demo">
                Demo locations are synthetic, not real donation facilities.
                External directions are disabled; confirm a genuine drop-off
                location with your coordinator.
              </p>
            )}
            {centres.length > 0 && (
              <ul
                className="donor-centre-grid"
                aria-label="Collection centres on this page"
              >
                {centres.map((centre) => (
                  <li key={centre.id}>
                    <Card
                      className="donor-centre-card"
                      data-selected={selected === centre.id}
                    >
                      <h2 className="flex items-start gap-2 font-semibold">
                        <Warehouse
                          size={20}
                          className="mt-1 shrink-0"
                          aria-hidden="true"
                        />
                        {centre.name}
                      </h2>
                      <p className="text-sm/6 text-muted-foreground">
                        {centre.publicAddress}
                      </p>
                      {!coordinates(centre) && (
                        <p className="text-sm text-muted-foreground">
                          Coordinates unavailable. Use the listed address.
                        </p>
                      )}
                      <div className="donor-centre-actions">
                        <Button
                          variant="quiet"
                          aria-pressed={selected === centre.id}
                          onClick={() => setSelected(centre.id)}
                        >
                          Select centre
                          <span className="sr-only">: {centre.name}</span>
                        </Button>
                        <Link
                          className={buttonStyles()}
                          to="/donor/donate"
                          state={{ centre }}
                        >
                          Donate here
                          <span className="sr-only">: {centre.name}</span>
                        </Link>
                      </div>
                      {!isDemoLocation(centre) && (
                        <Directions
                          location={centre}
                          publicAddress
                          label="Get directions"
                        />
                      )}
                    </Card>
                  </li>
                ))}
              </ul>
            )}
            {!centres.length && (
              <Card>
                <p>
                  {cursors.length || query.currentData?.meta.nextCursor
                    ? "No active collection centres on this page. More locations may be available on another page."
                    : "No active collection centres are listed yet."}
                </p>
              </Card>
            )}
            <nav
              className="flex flex-wrap gap-2"
              aria-label="Collection centre pagination"
            >
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => {
                  setSelected(undefined);
                  setCursors(cursors.slice(0, -1));
                }}
              >
                Previous centres
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() => {
                  setSelected(undefined);
                  setCursors([...cursors, query.currentData!.meta.nextCursor!]);
                }}
              >
                Next centres
              </Button>
            </nav>
            {centres.some((centre) => coordinates(centre)) && (
              <div className="donor-centre-map">
                <MapPanel
                  title="Collection centre map"
                  publicTiles
                  locations={centres.map((c) => ({
                    ...c,
                    type: "CENTRE" as const,
                  }))}
                  selectedLocation={selected}
                  onLocationSelect={setSelected}
                  aside={
                    chosen && (
                      <div className="space-y-3">
                        <h3 className="font-semibold">{chosen.name}</h3>
                        <p className="text-sm/6">{chosen.publicAddress}</p>
                        {!coordinates(chosen) && (
                          <p className="text-sm text-muted-foreground">
                            Coordinates unavailable. Use the listed address.
                          </p>
                        )}
                        <Link
                          className={buttonStyles()}
                          to="/donor/donate"
                          state={{ centre: chosen }}
                        >
                          Donate here
                        </Link>
                        {!isDemoLocation(chosen) && (
                          <Directions
                            location={chosen}
                            publicAddress
                            label="Get directions"
                          />
                        )}
                      </div>
                    )
                  }
                />
              </div>
            )}
          </>
        )}
      </div>
    </PageEntrance>
  );
}
