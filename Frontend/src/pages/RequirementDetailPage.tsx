import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAppSelector } from "../app/hooks";
import { useGetRequirementQuery } from "../features/requirements/api";
import {
  requirementError,
  type RequirementDto,
} from "../features/requirements/contracts";
import {
  RequirementSummary,
  RequirementLoading,
} from "../features/requirements/RequirementSummary";
import RequirementFormPage from "./RequirementFormPage";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
export default function RequirementDetailPage({
  edit = false,
}: {
  edit?: boolean;
}) {
  const { id = "" } = useParams();
  const admin = useAppSelector(
    (state) => state.session.profile?.role === "ADMIN",
  );
  const query = useGetRequirementQuery(id);
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState<RequirementDto>();
  const row = saved ?? query.currentData?.data;
  if (edit && row && !saved && !query.isError)
    return (
      <>
        {conflict && (
          <div
            role="alert"
            className="mb-5 rounded-md border border-warning bg-warning-bg p-4 text-sm/6 text-warning"
          >
            The requirement changed or the action was rejected. Current server
            values were requested. Review them and make your intended changes
            again; nothing was overwritten.
          </div>
        )}
        <RequirementFormPage
          key={row.version}
          current={row}
          onSaved={setSaved}
          onConflict={async () => {
            setConflict(true);
            await query.refetch();
          }}
        />
      </>
    );
  return (
    <PageEntrance>
      <PageHeader
        title={saved ? "Requirement updated" : "Requirement details"}
        description="Current target, active commitments and verified delivery are shown separately."
      />
      <div className="mt-6 grid max-w-4xl gap-5">
        {query.isFetching && !row ? (
          <RequirementLoading />
        ) : query.isError && !saved ? (
          <Card>
            <p role="alert">{requirementError(query.error, "read")}</p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry requirement
            </Button>
          </Card>
        ) : (
          row && <RequirementSummary requirement={row} admin={admin} details />
        )}
        <Link
          className="inline-flex min-h-11 items-center underline"
          to={admin ? "/admin/requirements" : "/shelter/requirements"}
        >
          Back to requirements
        </Link>
      </div>
    </PageEntrance>
  );
}
