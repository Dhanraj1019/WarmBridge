import { Link, useNavigate, useParams } from "react-router-dom";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Label } from "../../components/ui/Label";
import { PageHeader } from "../../components/shared/PageHeader";
import { FormAlert } from "../../components/shared/FormFeedback";
import {
  useManagementOperationQuery,
  useManagementOperationsQuery,
  useRetryManagementOperationMutation,
  useProvisionManagementUserMutation,
  useManagementUsersQuery,
} from "./api";
import { useSubmission } from "./useSubmission";
import type { ManagedOrganization } from "./contracts";
import { ManagementDirectory } from "./ManagementDirectory";
import { LifecycleControls, LifecycleOperationPanel } from "./LifecyclePanels";
import { InvitationControls } from "./InvitationControls";

export function ManagementLoadState({
  error,
  failure,
  retry,
}: {
  error?: boolean;
  failure?: unknown;
  retry: () => unknown;
}) {
  return (
    <Card>
      <p role={error ? "alert" : "status"}>
        {error ? managementReadMessage(failure) : "Loading details..."}
      </p>
      {error && <Button onClick={() => void retry()}>Try again</Button>}
    </Card>
  );
}
function managementReadMessage(failure: unknown) {
  if (failure && typeof failure === "object") {
    if ("status" in failure && failure.status === 404)
      return "Administrator management is unavailable on the configured backend. The management API must be deployed before this directory can load.";
    if ("status" in failure && failure.status === "FETCH_ERROR")
      return "The administrator API could not be reached. Check your connection and ask the administrator to verify backend deployment and the allowed browser origin.";
    if (
      ("status" in failure && failure.status === "PARSING_ERROR") ||
      ("name" in failure && failure.name === "ZodError")
    )
      return "The administrator API returned incompatible details. Ask the administrator to check backend compatibility and directory records.";
  }
  return "These details could not be loaded.";
}
export function ProvisionUserForm({
  organization,
}: {
  organization?: ManagedOrganization;
}) {
  const [create] = useProvisionManagementUserMutation();
  const navigate = useNavigate();
  const submission = useSubmission();
  const role = organization
    ? organization.type === "CENTRE"
      ? "CENTRE_MANAGER"
      : "SHELTER_MANAGER"
    : "VOLUNTEER";
  return (
    <Card>
      <h2 className="text-lg font-semibold">
        {organization ? "Invite a manager" : "Invite a volunteer"}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        An invitation will be sent by email. The recipient must choose a new
        password at first login.
      </p>
      {organization && !organization.active && (
        <p className="mt-3 rounded-md bg-muted p-3 text-sm">
          This organization is inactive. A manager account can be prepared, but
          operational work remains unavailable until the organization is active.
        </p>
      )}
      <form
        aria-busy={submission.pending}
        className="mt-5 grid max-w-xl gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const body = {
            displayName: String(form.get("displayName")).trim(),
            email: String(form.get("email")).trim(),
            role,
            ...(organization
              ? {
                  organizationId: organization.id,
                  expectedOrganizationVersion: organization.version,
                }
              : {}),
          };
          void submission.submit(body, async (key) => {
            const result = await create({ body, key }).unwrap();
            navigate(`/admin/management-operations/${result.data.operationId}`);
          });
        }}
      >
        {submission.error && <FormAlert>{submission.error}</FormAlert>}
        <div>
          <Label htmlFor="invite-name">Full name</Label>
          <Input
            id="invite-name"
            name="displayName"
            required
            minLength={2}
            maxLength={100}
            disabled={submission.pending}
            autoComplete="off"
          />
        </div>
        <div>
          <Label htmlFor="invite-email">Email address</Label>
          <Input
            id="invite-email"
            name="email"
            type="email"
            required
            maxLength={128}
            disabled={submission.pending}
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={submission.pending}>
          {submission.pending
            ? "Creating account..."
            : "Create account and invite"}
        </Button>
      </form>
    </Card>
  );
}
export function OrganizationManagers({
  organization,
}: {
  organization: ManagedOrganization;
}) {
  const [cursor, setCursor] = useState<string>();
  const query = useManagementUsersQuery({
    organizationId: organization.id,
    cursor,
  });
  return (
    <Card>
      <h2 className="text-lg font-semibold">Managers</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        This list includes provisioned and reviewed legacy managers linked to
        this organization. Existing accounts appear after their directory
        linkage has been verified and reconciled.
      </p>
      {!query.currentData ? (
        <ManagementLoadState
          error={query.isError}
          failure={query.error}
          retry={query.refetch}
        />
      ) : (
        <>
          {query.isError && (
            <FormAlert>
              The latest manager details could not be loaded. Refresh before
              reviewing a lifecycle action.
            </FormAlert>
          )}
          {query.isFetching && <p role="status">Refreshing managers...</p>}
          {query.currentData!.data.length ? (
            <ul className="mt-3 grid gap-3">
              {query.currentData!.data.map((user) => (
                <li key={user.userId} className="min-w-0 break-words">
                  <span className="font-medium">{user.displayName}</span> ·{" "}
                  {user.active
                    ? "Active profile"
                    : "Inactive application account"}{" "}
                  {user.operationId ? (
                    <Link
                      className="underline"
                      to={`/admin/management-operations/${user.operationId}`}
                    >
                      Invitation status
                    </Link>
                  ) : (
                    <span>Reviewed legacy account</span>
                  )}
                  <LifecycleControls
                    target={user}
                    organization={organization}
                    unavailable={query.isError || query.isFetching}
                  />
                  <InvitationControls
                    user={user}
                    unavailable={query.isError || query.isFetching}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3">No managers on this page.</p>
          )}
          <div className="mt-4 flex gap-3">
            <Button
              variant="secondary"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Refresh managers
            </Button>
            {cursor && (
              <Button variant="secondary" onClick={() => setCursor(undefined)}>
                First page
              </Button>
            )}
            {query.currentData!.meta.nextCursor && (
              <Button
                variant="secondary"
                onClick={() => setCursor(query.currentData!.meta.nextCursor!)}
              >
                Next page
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
export function ProvisioningStatus({ id }: { id: string }) {
  const query = useManagementOperationQuery(id);
  const [retry] = useRetryManagementOperationMutation();
  const submission = useSubmission();
  const op = query.currentData?.data;
  if (op && "state" in op)
    return (
      <LifecycleOperationPanel
        op={op}
        fetching={query.isFetching}
        error={query.isError}
        refresh={query.refetch}
      />
    );
  return (
    <div className="space-y-6">
      {query.isError || !op || query.isFetching ? (
        <ManagementLoadState
          error={query.isError}
          failure={query.error}
          retry={query.refetch}
        />
      ) : (
        <Card>
          <h2 className="text-lg font-semibold">
            {op.stage === "READY"
              ? "Invitation queued"
              : op.reviewRequired
                ? "Review required"
                : "Provisioning in progress"}
          </h2>
          <p className="mt-3 break-words">
            {op.displayName} ({op.role.replaceAll("_", " ").toLowerCase()})
          </p>
          <p className="mt-3 break-words">
            Stage: {op.stage.replaceAll("_", " ").toLowerCase()}
          </p>
          <p className="mt-2 break-all text-sm text-muted-foreground">
            Operation reference: {op.operationId}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Last confirmed update:{" "}
            <time dateTime={op.updatedAt}>
              {new Date(op.updatedAt).toLocaleString()}
            </time>
          </p>
          {op.stage !== "READY" && !op.reviewRequired && (
            <p role="status" className="mt-3">
              The invitation request is pending. Acceptance does not confirm
              completion. Refresh status, or resume only when offered below.
            </p>
          )}
          {op.stage === "READY" && (
            <p className="mt-3">
              Cognito accepted the invitation request. Email delivery is not
              confirmed. The recipient must change their temporary password at
              first login.
            </p>
          )}
          {op.reviewRequired && (
            <p role="alert" className="mt-3">
              The provider outcome may be uncertain. An operator must review
              this operation before another account or invitation is attempted.
              Existing accounts are never adopted by matching email.
            </p>
          )}
          {op.retryAllowed && !op.reviewRequired && (
            <p className="mt-3 text-sm text-muted-foreground">
              If a resume request does not advance this status, contact the
              campaign operator with the operation reference. Avoid creating a
              duplicate account.
            </p>
          )}
          {submission.error && <FormAlert>{submission.error}</FormAlert>}
          {submission.success && (
            <p role="status" className="mt-3 text-sm">
              {submission.success}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Refresh status
            </Button>
            {op.retryAllowed &&
              !op.reviewRequired &&
              [
                "RESERVED",
                "IDENTITY_RECORDED",
                "PROFILE_CREATED",
                "INVITE_QUEUED",
              ].includes(op.stage) && (
                <Button
                  disabled={submission.pending}
                  onClick={() => {
                    const body = { expectedVersion: op.version };
                    void submission.submit(
                      body,
                      async (key) => {
                        await retry({ id, body, key }).unwrap();
                        await query.refetch();
                      },
                      "Resume request accepted. The confirmed status is shown above; completion is not implied.",
                    );
                  }}
                >
                  {op.kind === "RESEND_INVITATION"
                    ? "Resume invitation request"
                    : "Resume provisioning"}
                </Button>
              )}
            <Link
              className="inline-flex min-h-11 items-center underline"
              to="/admin/management-operations"
            >
              All provisioning operations
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
export function ManagementOperationPage() {
  const { id = "" } = useParams();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Management operation"
        description="Review the confirmed status before retrying an account or lifecycle request."
      />
      <ProvisioningStatus key={id} id={id} />
    </div>
  );
}
export function ManagementOperationsPage() {
  const [cursor, setCursor] = useState<string>();
  const navigate = useNavigate();
  const query = useManagementOperationsQuery({ cursor });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Provisioning operations"
        description="Recover accepted submissions, including accounts whose profiles have not yet been created."
      />
      <Card>
        <h2 className="text-lg font-semibold">Find a management operation</h2>
        <p className="mt-2 text-sm">
          Lifecycle operations can be opened using their accepted operation
          reference. The list below contains provisioning operations only.
        </p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const reference = String(
              new FormData(event.currentTarget).get("reference"),
            ).trim();
            navigate(
              `/admin/management-operations/${encodeURIComponent(reference)}`,
            );
          }}
        >
          <div className="min-w-0 flex-1">
            <Label htmlFor="operation-reference">Operation reference</Label>
            <Input
              id="operation-reference"
              name="reference"
              required
              pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"
              maxLength={36}
            />
          </div>
          <Button type="submit">Open operation</Button>
        </form>
      </Card>
      {query.isError || !query.currentData || query.isFetching ? (
        <ManagementLoadState
          error={query.isError}
          failure={query.error}
          retry={query.refetch}
        />
      ) : (
        <>
          {query.currentData!.data.length ? (
            <ManagementDirectory
              columns={["Account", "Role", "Provisioning stage"]}
              rows={query.currentData!.data.map((op) => ({
                id: op.operationId,
                cells: [
                  <Link
                    className="inline-flex min-h-11 items-center font-medium underline"
                    to={`/admin/management-operations/${op.operationId}`}
                  >
                    {op.displayName}
                  </Link>,
                  op.role.replaceAll("_", " "),
                  op.stage.replaceAll("_", " "),
                ],
              }))}
            />
          ) : (
            <Card>
              <p>No provisioning operations on this page.</p>
            </Card>
          )}
          <div className="flex gap-3">
            {cursor && (
              <Button variant="secondary" onClick={() => setCursor(undefined)}>
                First page
              </Button>
            )}
            {query.currentData!.meta.nextCursor && (
              <Button
                variant="secondary"
                onClick={() => setCursor(query.currentData!.meta.nextCursor!)}
              >
                Next page
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
