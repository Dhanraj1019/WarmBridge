import { useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { Select } from "../components/ui/Select";
import { Button } from "../components/ui/Button";
import { FormAlert } from "../components/shared/FormFeedback";
import { PageHeader } from "../components/shared/PageHeader";
import {
  useManagementOrganizationsQuery,
  useManagementOrganizationQuery,
  useSaveManagementOrganizationMutation,
  useProvisionManagementUserMutation,
} from "../features/management/api";
import type { ManagedOrganization } from "../features/management/contracts";
import {
  ManagementLoadState,
  OrganizationManagers,
  ProvisionUserForm,
} from "../features/management/ManagementPanels";
import { ManagementDirectory } from "../features/management/ManagementDirectory";
import { useSubmission } from "../features/management/useSubmission";
import { LifecycleControls } from "../features/management/LifecyclePanels";
import { OrganizationLocationPicker } from "../features/locations/OrganizationLocationPicker";
import {
  useLocationConfigurationQuery,
  type LocationSelection,
} from "../features/locations/selection-api";

function OrganizationForm({
  type,
  organization,
  base,
}: {
  type: "CENTRE" | "SHELTER";
  organization?: ManagedOrganization;
  base: string;
}) {
  const [save] = useSaveManagementOrganizationMutation();
  const [provision] = useProvisionManagementUserMutation();
  const [managerName, setManagerName] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const managerKeys = useRef(new Map<string, string>());
  const [createdOrganization, setCreatedOrganization] = useState<{
    id: string;
    version: number;
  }>();
  const navigate = useNavigate();
  const submission = useSubmission();
  const [coordinateError, setCoordinateError] = useState("");
  const [editLocation, setEditLocation] = useState(
    !organization || !organization.active,
  );
  const locationEditable = editLocation && !organization?.active;
  const [privacy, setPrivacy] = useState(
    organization?.locationPrivacy === "UNREVIEWED"
      ? ""
      : (organization?.locationPrivacy ?? "PROTECTED"),
  );
  const [publicConsent, setPublicConsent] = useState(false);
  const [selection, setSelection] = useState<LocationSelection>();
  const providerPermitted =
    locationEditable &&
    privacy === "PUBLIC" &&
    (!organization || organization.locationPrivacy === "PUBLIC");
  const config = useLocationConfigurationQuery("admin", {
    skip: !providerPermitted,
  });
  const providerEnabled =
    providerPermitted && !config.isError && config.data?.data.enabled === true;
  const inviteManager = async (target: { id: string; version: number }) => {
    const body = {
      displayName: managerName.trim(),
      email: managerEmail.trim(),
      role: type === "CENTRE" ? "CENTRE_MANAGER" : "SHELTER_MANAGER",
      organizationId: target.id,
      expectedOrganizationVersion: target.version,
    };
    const identity = JSON.stringify(body);
    let key = managerKeys.current.get(identity);
    if (!key) {
      key = crypto.randomUUID();
      managerKeys.current.set(identity, key);
    }
    const result = await provision({ body, key }).unwrap();
    navigate(`/admin/management-operations/${result.data.operationId}`);
  };
  return (
    <Card>
      <form
        aria-busy={submission.pending}
        className="grid max-w-2xl gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          setCoordinateError("");
          if (createdOrganization) {
            void submission.submit(
              { createdOrganization, managerName, managerEmail },
              () => inviteManager(createdOrganization),
            );
            return;
          }
          if (providerEnabled && (!publicConsent || !selection)) {
            setCoordinateError(
              "Select and confirm a public location before saving.",
            );
            return;
          }
          const form = new FormData(event.currentTarget);
          const lat = String(form.get("latitude") ?? "").trim(),
            lon = String(form.get("longitude") ?? "").trim();
          if (
            Boolean(lat) !== Boolean(lon) ||
            (lat &&
              (!Number.isFinite(Number(lat)) ||
                !Number.isFinite(Number(lon)) ||
                Math.abs(Number(lat)) > 90 ||
                Math.abs(Number(lon)) > 180))
          ) {
            setCoordinateError(
              "Enter both coordinates in their valid ranges, or leave both blank. Zero is valid.",
            );
            return;
          }
          if (
            locationEditable &&
            privacy === "PUBLIC" &&
            form.get("publicReview") !== "on"
          ) {
            setCoordinateError(
              "Confirm the public disclosure review before saving.",
            );
            return;
          }
          const body =
            organization && !locationEditable
              ? {
                  name: String(form.get("name")).trim(),
                  expectedVersion: organization.version,
                }
              : {
                  name: String(form.get("name")).trim(),
                  location:
                    providerEnabled && selection
                      ? {
                          mode: "MAPBOX",
                          ticket: selection.ticket,
                          confirmed: true,
                        }
                      : {
                          mode: "MANUAL",
                          publicAddress: String(
                            form.get("publicAddress"),
                          ).trim(),
                          coordinates: lat
                            ? { latitude: Number(lat), longitude: Number(lon) }
                            : null,
                        },
                  locationPrivacy: privacy,
                  reviewReason: String(form.get("reviewReason")).trim(),
                  confirmPublicDisclosure: form.get("publicReview") === "on",
                  ...(organization
                    ? { expectedVersion: organization.version }
                    : { type }),
                };
          void submission.submit(body, async (key) => {
            const result = await save({
              id: organization?.id,
              body,
              key,
            }).unwrap();
            if (!organization && managerName.trim() && managerEmail.trim()) {
              setCreatedOrganization(result.data);
              await inviteManager(result.data);
              return;
            }
            navigate(`${base}/${encodeURIComponent(result.data.id)}`, {
              state: {
                managementNotice: organization
                  ? "Organization updated."
                  : "Organization created. It remains inactive.",
              },
            });
          });
        }}
      >
        {submission.error && <FormAlert>{submission.error}</FormAlert>}
        {coordinateError && <FormAlert>{coordinateError}</FormAlert>}
        {createdOrganization && (
          <p role="status" className="rounded-md bg-warning-bg p-3 text-sm">
            Organization saved. Manager provisioning has not been confirmed.
            Retry the unchanged manager details to recover the same invitation
            request, or open the saved organization.
          </p>
        )}
        <fieldset
          className="grid min-w-0 gap-5"
          disabled={submission.pending || !!createdOrganization}
        >
          <div>
            <Label htmlFor="org-name">Name</Label>
            <Input
              id="org-name"
              name="name"
              required
              minLength={2}
              maxLength={150}
              defaultValue={organization?.name}
              disabled={submission.pending}
            />
          </div>
          {organization && !organization.active && (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={editLocation}
                disabled={submission.pending}
                onChange={(event) => setEditLocation(event.target.checked)}
              />
              Update address, coordinates and privacy review
            </label>
          )}
          {!providerEnabled && (
            <div>
              <Label htmlFor="org-address">Address</Label>
              <Input
                id="org-address"
                name="publicAddress"
                required
                maxLength={500}
                defaultValue={organization?.publicAddress}
                disabled={submission.pending || !locationEditable}
              />
            </div>
          )}
          {organization?.active && (
            <p className="text-sm text-muted-foreground">
              Location changes are permitted only while the organization is
              inactive.
            </p>
          )}
          {!providerEnabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="org-lat">Latitude (optional)</Label>
                <Input
                  id="org-lat"
                  name="latitude"
                  type="number"
                  min={-90}
                  max={90}
                  step="any"
                  defaultValue={organization?.latitude}
                  disabled={submission.pending || !locationEditable}
                />
              </div>
              <div>
                <Label htmlFor="org-lon">Longitude (optional)</Label>
                <Input
                  id="org-lon"
                  name="longitude"
                  type="number"
                  min={-180}
                  max={180}
                  step="any"
                  defaultValue={organization?.longitude}
                  disabled={submission.pending || !locationEditable}
                />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="org-privacy">Location privacy</Label>
            <Select
              id="org-privacy"
              name="privacy"
              value={
                !locationEditable && organization
                  ? organization.locationPrivacy
                  : privacy
              }
              onChange={(event) => {
                setPrivacy(event.target.value);
                setSelection(undefined);
                setPublicConsent(false);
              }}
              required={locationEditable}
              disabled={submission.pending || !locationEditable}
            >
              {organization?.locationPrivacy === "UNREVIEWED" && (
                <option value="UNREVIEWED">
                  Unreviewed — existing classification
                </option>
              )}
              {locationEditable &&
                organization?.locationPrivacy === "UNREVIEWED" && (
                  <option value="">Choose a reviewed classification</option>
                )}
              <option value="PROTECTED">Protected — private</option>
              <option value="PUBLIC">Public — reviewed disclosure</option>
              <option value="DEMONSTRATION">
                Demonstration — synthetic location
              </option>
            </Select>
          </div>
          <div>
            <Label htmlFor="org-reason">Privacy review reason</Label>
            <Input
              id="org-reason"
              name="reviewReason"
              required={locationEditable}
              minLength={5}
              maxLength={500}
              disabled={submission.pending || !locationEditable}
            />
          </div>
          {privacy === "PUBLIC" && locationEditable && (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                name="publicReview"
                type="checkbox"
                checked={publicConsent}
                onChange={(event) => {
                  setPublicConsent(event.target.checked);
                  if (!event.target.checked) setSelection(undefined);
                }}
                disabled={submission.pending || !locationEditable}
              />
              I have reviewed and approve public disclosure of this address and
              coordinates.
            </label>
          )}
          {providerEnabled && publicConsent && (
            <OrganizationLocationPicker
              key={`${privacy}-${organization?.version ?? "new"}`}
              context={{
                type,
                locationPrivacy: "PUBLIC",
                confirmPublicDisclosure: true,
                ...(organization
                  ? {
                      organizationId: organization.id,
                      expectedVersion: organization.version,
                    }
                  : {}),
              }}
              value={selection}
              onChange={setSelection}
              disabled={submission.pending}
            />
          )}
          {providerEnabled && !publicConsent && (
            <p className="text-sm">
              Approve public disclosure before opening Mapbox search or the map.
              Protected and synthetic locations use the internal manual
              workflow.
            </p>
          )}
          {providerPermitted && !providerEnabled && (
            <p className="text-sm text-muted-foreground">
              Mapbox selection is unavailable until the backend provider
              configuration and billing approval are enabled. The existing
              reviewed manual workflow remains available.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {providerEnabled
              ? "Only confirmed selections are submitted."
              : "Manual location review."}{" "}
            Saving an organization does not activate it.
          </p>
        </fieldset>
        {!organization && (
          <fieldset
            className="grid min-w-0 gap-4 rounded-md border border-border p-3"
            disabled={submission.pending}
          >
            <legend className="px-1 text-sm font-medium">
              Invite a manager (optional)
            </legend>
            <p className="text-sm text-muted-foreground">
              Organization creation and account provisioning are separate steps.
              An accepted invitation is confirmed on its operation page.
            </p>
            <div>
              <Label htmlFor="org-manager-name">Manager full name</Label>
              <Input
                id="org-manager-name"
                value={managerName}
                required={!!managerEmail}
                minLength={2}
                maxLength={100}
                onChange={(e) => setManagerName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="org-manager-email">Manager email</Label>
              <Input
                id="org-manager-email"
                type="email"
                value={managerEmail}
                required={!!managerName}
                maxLength={128}
                onChange={(e) => setManagerEmail(e.target.value)}
              />
            </div>
          </fieldset>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={submission.pending}>
            {submission.pending
              ? "Saving..."
              : createdOrganization
                ? "Retry manager invitation"
                : "Save organization"}
          </Button>
          <Link
            className="inline-flex min-h-11 items-center underline"
            to={
              createdOrganization
                ? `${base}/${encodeURIComponent(createdOrganization.id)}`
                : organization
                  ? `${base}/${encodeURIComponent(organization.id)}`
                  : base
            }
          >
            Cancel
          </Link>
        </div>
      </form>
    </Card>
  );
}
function OrganizationDetail({
  id,
  type,
  base,
  edit,
}: {
  id: string;
  type: "CENTRE" | "SHELTER";
  base: string;
  edit: boolean;
}) {
  const query = useManagementOrganizationQuery(id);
  const org = query.currentData?.data;
  if (!org)
    return (
      <ManagementLoadState
        error={query.isError}
        failure={query.error}
        retry={query.refetch}
      />
    );
  if (org.type !== type)
    return (
      <Card>
        <p role="alert">This organization belongs to a different directory.</p>
      </Card>
    );
  if (edit)
    return (
      <>
        {query.isError && (
          <FormAlert>
            The latest organization details could not be loaded. Your draft is
            preserved. Refresh before retrying a version conflict.
          </FormAlert>
        )}
        <OrganizationForm
          key={`${id}:${org.version}`}
          type={type}
          organization={org}
          base={base}
        />
      </>
    );
  return (
    <>
      <Card>
        <h2 className="text-xl font-semibold break-words">{org.name}</h2>
        <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">Status</dt>
            <dd>{org.active ? "Active" : "Inactive"}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Location privacy</dt>
            <dd>{org.locationPrivacy}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-sm text-muted-foreground">Address</dt>
            <dd className="break-words">{org.publicAddress}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Coordinates</dt>
            <dd>
              {org.latitude === undefined
                ? "Not configured"
                : `${org.latitude}, ${org.longitude}`}
            </dd>
          </div>
        </dl>
        <Link
          className="mt-5 inline-flex min-h-11 items-center underline"
          to={`${base}/${encodeURIComponent(id)}/edit`}
        >
          Edit organization
        </Link>
        <Button
          className="ml-3"
          variant="secondary"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh organization
        </Button>
        {!org.active && (
          <p role="status" className="mt-4 rounded-md bg-muted p-3 text-sm">
            This organization is inactive. Managers may be invited, but donation
            and delivery operations remain unavailable.
          </p>
        )}
        {org.type === "SHELTER" && (
          <p className="mt-3 text-sm text-muted-foreground">
            Shelter locations are restricted to authorized users. Protected and
            unreviewed locations are not sent to an address provider.
          </p>
        )}
        <LifecycleControls
          target={org}
          unavailable={query.isError || query.isFetching}
        />
      </Card>
      <OrganizationManagers key={id} organization={org} />
      <ProvisionUserForm organization={org} />
    </>
  );
}
export default function AdminOrganizationsPage({
  type,
}: {
  type: "CENTRE" | "SHELTER";
}) {
  const { id } = useParams();
  const location = useLocation();
  const base =
    type === "CENTRE" ? "/admin/collection-centres" : "/admin/shelters";
  const title = type === "CENTRE" ? "Collection centres" : "Shelters";
  const create = location.pathname === `${base}/new`;
  const [cursor, setCursor] = useState<string>();
  const query = useManagementOrganizationsQuery(
    { type, cursor },
    { skip: Boolean(id || create) },
  );
  return (
    <div className="space-y-6">
      {typeof location.state?.managementNotice === "string" &&
        [
          "Organization updated.",
          "Organization created. It remains inactive.",
        ].includes(location.state.managementNotice) && (
          <p
            role="status"
            className="rounded-md border border-border bg-success-bg p-3 text-sm text-success"
          >
            {location.state.managementNotice}
          </p>
        )}
      <PageHeader
        title={
          create
            ? `Create ${type === "CENTRE" ? "collection centre" : "shelter"}`
            : title
        }
        description="Manage campaign organizations and their managers."
        actions={
          <Link
            className="inline-flex min-h-11 items-center underline"
            to={id || create ? base : `${base}/new`}
          >
            {id || create
              ? `Back to ${title.toLowerCase()}`
              : "Create organization"}
          </Link>
        }
      />
      {create ? (
        <OrganizationForm type={type} base={base} />
      ) : id ? (
        <OrganizationDetail
          key={id}
          id={id}
          type={type}
          base={base}
          edit={location.pathname.endsWith("/edit")}
        />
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
              columns={["Organization", "Status and privacy", "Address"]}
              rows={query.currentData!.data.map((org) => ({
                id: org.id,
                cells: [
                  <Link
                    className="inline-flex min-h-11 items-center font-medium underline"
                    to={`${base}/${encodeURIComponent(org.id)}`}
                  >
                    {org.name}
                  </Link>,
                  `${org.active ? "Active" : "Inactive"} / ${org.locationPrivacy}`,
                  org.publicAddress,
                ],
              }))}
            />
          ) : (
            <Card>
              <p>No organizations on this page.</p>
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
