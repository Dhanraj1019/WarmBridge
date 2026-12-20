import { DonorCollectionCentres } from "../features/donations/DonorCollectionCentres";
import { LocationDetails } from "../features/locations/LocationDetails";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAppSelector } from "../app/hooks";
import { useGetCollectionCentresQuery } from "../features/donations/api";
import { Brand } from "../components/shared/Brand";
import { PageEntrance } from "../components/shared/PageEntrance";
import { PageHeader } from "../components/shared/PageHeader";
import { Button } from "../components/ui/Button";
import { buttonStyles } from "../components/ui/buttonStyles";
import { Card } from "../components/ui/Card";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
function ExistingCollectionCentresPage({
  publicPage = false,
}: {
  publicPage?: boolean;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const profile = useAppSelector((state) => state.session.profile);
  const query = useGetCollectionCentresQuery({
    limit: 25,
    cursor: cursors.at(-1),
  });
  const content = (
    <PageEntrance>
      <PageHeader
        title="Collection centres"
        description="Find a collection point for your winter essentials. Confirm the location before travelling."
      />
      <div className="mt-6 space-y-5" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <p role="status" className="flex gap-2">
            <LoadingIndicator />
            Loading collection centres…
          </p>
        ) : query.isError ? (
          <Card>
            <p role="alert">We couldn’t load collection centres.</p>
            <Button className="mt-4" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Card>
        ) : (
          <>
            <p className="text-sm/6 text-muted-foreground">
              Active centres on this page only. Use pagination to inspect more
              locations.
            </p>
            {!!query.currentData?.data.length && (
              <ul
                className="grid gap-4 sm:grid-cols-2"
                aria-label="Collection centres on this page"
              >
                {query.currentData.data.map((centre) => (
                  <li key={centre.id}>
                    <Card>
                      <LocationDetails
                        location={centre}
                        label="Collection centre"
                        publicAddress
                      />
                      <Link
                        className={buttonStyles()}
                        to={
                          profile?.role === "DONOR" ? "/donor/donate" : "/login"
                        }
                        state={{ centre }}
                      >
                        {profile?.role === "DONOR"
                          ? "Donate here"
                          : "Sign in to donate"}
                      </Link>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
            {!query.currentData?.data.length && (
              <Card>
                <p>
                  {cursors.length
                    ? "No active centres on this page. Continue if another page is available."
                    : "No active collection centres are listed yet."}
                </p>
              </Card>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => {
                  setCursors(cursors.slice(0, -1));
                }}
              >
                Previous centres
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setCursors([...cursors, query.currentData!.meta.nextCursor!])
                }
              >
                Next centres
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
  return publicPage ? (
    <div className="min-h-svh">
      <header className="flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 sm:px-8">
        <Brand />
        <Link className={buttonStyles("secondary")} to="/">
          My workspace
        </Link>
      </header>
      <main id="main-content" className="mx-auto max-w-[1200px] p-4 sm:p-8">
        {content}
      </main>
    </div>
  ) : (
    content
  );
}

export default function CollectionCentresPage({
  publicPage = false,
}: {
  publicPage?: boolean;
}) {
  const role = useAppSelector((state) => state.session.profile?.role);
  return !publicPage && role === "DONOR" ? (
    <DonorCollectionCentres />
  ) : (
    <ExistingCollectionCentresPage publicPage={publicPage} />
  );
}
