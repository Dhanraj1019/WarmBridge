import { useState } from "react";
import { LocationDetails } from "./LocationDetails";
import { useGetOrganizationsQuery } from "./api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
export function OrganizationDirectory() {
  const [pages, setPages] = useState<string[]>([]);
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
        <div className="mt-3 space-y-3">
          <h2 className="font-semibold">Organization locations</h2>
          {query.currentData?.data.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {query.currentData.data.map((location) => (
                <li key={location.id}>
                  <Card>
                    <LocationDetails
                      location={location}
                      label={
                        location.type === "CENTRE"
                          ? "Collection centre"
                          : "Shelter"
                      }
                    />
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <p>No organizations on this page.</p>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!pages.length || query.isFetching}
          onClick={() => {
            setPages(pages.slice(0, -1));
          }}
        >
          Previous organizations
        </Button>
        <Button
          variant="secondary"
          disabled={!query.currentData?.meta.nextCursor || query.isFetching}
          onClick={() => {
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
