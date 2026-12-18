import { useState } from "react";
import { Link } from "react-router-dom";
import { MapPin } from "lucide-react";
import { useAppSelector } from "../app/hooks";
import { useGetCollectionCentresQuery } from "../features/donations/api";
import { CentreAddress } from "../features/donations/DonationSummary";
import { Brand } from "../components/shared/Brand";
import { PageEntrance } from "../components/shared/PageEntrance";
import { PageHeader } from "../components/shared/PageHeader";
import { Button } from "../components/ui/Button";
import { buttonStyles } from "../components/ui/buttonStyles";
import { Card } from "../components/ui/Card";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
export default function CollectionCentresPage({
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
            <div className="grid gap-4 md:grid-cols-2">
              {query.currentData?.data.map((centre) => (
                <Card key={centre.id} className="flex min-w-0 flex-col gap-4">
                  <MapPin className="text-glacier" aria-hidden="true" />
                  <CentreAddress centre={centre} />
                  <Link
                    className={buttonStyles("secondary", "mt-auto self-start")}
                    to={profile?.role === "DONOR" ? "/donor/donate" : "/login"}
                    state={{ centre }}
                  >
                    {profile?.role === "DONOR"
                      ? "Donate here"
                      : "Sign in to donate"}
                  </Link>
                </Card>
              ))}
            </div>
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
                onClick={() => setCursors(cursors.slice(0, -1))}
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
