import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Label } from "../components/ui/Label";
import { Input } from "../components/ui/Input";
import { PageHeader } from "../components/shared/PageHeader";
import { FormAlert } from "../components/shared/FormFeedback";
import {
  useManagementUsersQuery,
  useManagementUserQuery,
  useEditManagementUserMutation,
} from "../features/management/api";
import {
  ManagementLoadState,
  ProvisionUserForm,
  ProvisioningStatus,
} from "../features/management/ManagementPanels";
import { ManagementDirectory } from "../features/management/ManagementDirectory";
import { useSubmission } from "../features/management/useSubmission";
import { LifecycleControls } from "../features/management/LifecyclePanels";
import { InvitationControls } from "../features/management/InvitationControls";

function VolunteerDetails({ id }: { id: string }) {
  const query = useManagementUserQuery(id);
  const [edit] = useEditManagementUserMutation();
  const submission = useSubmission();
  const user = query.currentData?.data;
  if (!user)
    return (
      <ManagementLoadState
        error={query.isError}
        failure={query.error}
        retry={query.refetch}
      />
    );
  if (user.role !== "VOLUNTEER")
    return (
      <Card>
        <p role="alert">This account is not a volunteer.</p>
      </Card>
    );
  return (
    <>
      <Card>
        {query.isError && (
          <FormAlert>
            The latest profile could not be loaded. Your draft is preserved.
            Refresh before retrying a version conflict.
          </FormAlert>
        )}
        <h2 className="text-xl font-semibold break-words">
          {user.displayName}
        </h2>
        <InvitationControls
          user={user}
          unavailable={query.isError || query.isFetching}
        />
        <p className="mt-3">
          {user.active ? "Active profile" : "Inactive application account"}
        </p>
        {user.operationId ? (
          <Link
            className="mt-3 inline-flex min-h-11 items-center underline"
            to={`/admin/management-operations/${user.operationId}`}
          >
            Invitation status
          </Link>
        ) : (
          <span>Reviewed legacy account</span>
        )}
        {!user.active && (
          <p role="status" className="mt-3 text-sm">
            This account is not ready for access. The application account is
            inactive. Name editing requires an active account. Check invitation
            and lifecycle status separately before recovery.
          </p>
        )}
        {submission.success && (
          <p
            role="status"
            className="mt-3 rounded-md bg-success-bg p-3 text-sm text-success"
          >
            {submission.success}
          </p>
        )}
        <form
          aria-busy={submission.pending}
          key={user.version}
          className="mt-5 grid max-w-xl gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const body = {
              displayName: String(
                new FormData(event.currentTarget).get("displayName"),
              ).trim(),
              expectedVersion: user.version,
            };
            void submission.submit(
              body,
              async (key) => {
                await edit({ id, body, key }).unwrap();
              },
              "Volunteer profile updated.",
            );
          }}
        >
          {submission.error && <FormAlert>{submission.error}</FormAlert>}
          <div>
            <Label htmlFor="volunteer-name">Full name</Label>
            <Input
              id="volunteer-name"
              name="displayName"
              defaultValue={user.displayName}
              required
              minLength={2}
              maxLength={100}
              disabled={submission.pending || !user.active}
            />
          </div>
          <Button type="submit" disabled={submission.pending || !user.active}>
            Save name
          </Button>
        </form>
        <LifecycleControls
          target={user}
          unavailable={query.isError || query.isFetching}
        />
        <Button
          variant="secondary"
          className="mt-4"
          disabled={submission.pending || query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh profile
        </Button>
      </Card>
      {user.operationId && (
        <ProvisioningStatus key={user.operationId} id={user.operationId} />
      )}
    </>
  );
}
export default function AdminVolunteersPage() {
  const { id } = useParams();
  const create = useLocation().pathname === "/admin/volunteers/new";
  const [cursor, setCursor] = useState<string>();
  const query = useManagementUsersQuery(
    { role: "VOLUNTEER", cursor },
    { skip: Boolean(id || create) },
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title={create ? "Create volunteer account" : "Volunteers"}
        description="Manage volunteer profiles and account invitations."
        actions={
          <Link
            className="inline-flex min-h-11 items-center underline"
            to={id || create ? "/admin/volunteers" : "/admin/volunteers/new"}
          >
            {id || create ? "Back to volunteers" : "Create volunteer"}
          </Link>
        }
      />
      <Link
        className="inline-flex min-h-11 items-center underline"
        to="/admin/management-operations"
      >
        Provisioning operations
      </Link>
      <p className="text-sm text-muted-foreground">
        This directory includes provisioned and reviewed legacy volunteers.
        Existing accounts appear after their directory linkage has been verified
        and reconciled.
      </p>
      {create ? (
        <ProvisionUserForm />
      ) : id ? (
        <VolunteerDetails key={id} id={id} />
      ) : query.isError || !query.currentData || query.isFetching ? (
        <ManagementLoadState
          error={query.isError}
          failure={query.error}
          retry={query.refetch}
        />
      ) : (
        <>
          {query.currentData!.data.length ? (
            <ManagementDirectory
              columns={["Volunteer", "Application profile", "Provisioning"]}
              rows={query.currentData!.data.map((user) => ({
                id: user.userId,
                cells: [
                  <Link
                    className="inline-flex min-h-11 items-center font-medium underline"
                    to={`/admin/volunteers/${encodeURIComponent(user.userId)}`}
                  >
                    {user.displayName}
                  </Link>,
                  user.active ? "Active profile" : "Pending access",
                  user.operationId ? (
                    <Link
                      className="inline-flex min-h-11 items-center underline"
                      to={`/admin/management-operations/${user.operationId}`}
                    >
                      View confirmed status
                    </Link>
                  ) : (
                    <span>Reviewed legacy account</span>
                  ),
                ],
              }))}
            />
          ) : (
            <Card>
              <p>No volunteers on this page.</p>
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
