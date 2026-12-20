import { lazy } from "react";
const ShelterOverview = lazy(() =>
  import("../features/shelter/ShelterOverview").then((module) => ({
    default: module.ShelterOverview,
  })),
);
const CentreOverview = lazy(() =>
  import("../features/centre/CentreOverview").then((module) => ({
    default: module.CentreOverview,
  })),
);
const VolunteerOverview = lazy(() =>
  import("../features/volunteer/VolunteerOverview").then((module) => ({
    default: module.VolunteerOverview,
  })),
);
import { Link } from "react-router-dom";
import { useAppSelector } from "../app/hooks";
import { roleDetails } from "../features/auth/profile";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { InfoGrid, RecordDetails } from "../components/shared/RecordDetails";
import { buttonStyles } from "../components/ui/buttonStyles";
import { RoleDeliveryOverview } from "../features/deliveries/RoleDeliveryOverview";
const tasks = {
  ADMIN: [
    [
      "/admin/allocations",
      "Plan allocations",
      "Match available supplies to shelter needs and review delivery discrepancies.",
    ],
    [
      "/admin/inventory",
      "Campaign inventory",
      "Review stock across collection centres.",
    ],
    [
      "/admin/requirements",
      "Shelter requirements",
      "Review needs and verified fulfillment.",
    ],
  ],
  DONOR: [
    [
      "/donor/donate",
      "Pledge a donation",
      "Choose a collection centre and the items you can bring.",
    ],
    [
      "/donor/donations",
      "My donations",
      "Follow your pledges and physical receipts.",
    ],
    [
      "/donor/collection-centres",
      "Find a collection centre",
      "Choose a suitable drop-off point.",
    ],
  ],
  CENTRE_MANAGER: [
    [
      "/centre/deliveries",
      "Outgoing deliveries",
      "Confirm physical pickup for assigned deliveries.",
    ],
    [
      "/centre/receive",
      "Receive donations",
      "Count and record items against a pledge.",
    ],
    [
      "/centre/walk-in",
      "Walk-in donation",
      "Record items received without a pledge.",
    ],
  ],
  SHELTER_MANAGER: [
    [
      "/shelter/deliveries",
      "Incoming deliveries",
      "Verify the actual items received at your shelter.",
    ],
    [
      "/shelter/requirements/new",
      "New requirement",
      "Tell the campaign what your shelter needs.",
    ],
    [
      "/shelter/requirements",
      "Shelter requirements",
      "Review targets and verified fulfillment.",
    ],
  ],
  VOLUNTEER: [
    [
      "/volunteer/deliveries",
      "My deliveries",
      "Review your assignments and next actions.",
    ],
    [
      "/volunteer/tasks",
      "View available tasks",
      "Choose a delivery to review and claim.",
    ],
  ],
} as const;
export default function DashboardPage({
  showProfile = false,
}: {
  showProfile?: boolean;
}) {
  const profile = useAppSelector((state) => state.session.profile)!;
  const role = roleDetails[profile.role];
  if (profile.role === "SHELTER_MANAGER" && !showProfile)
    return <ShelterOverview />;
  if (profile.role === "CENTRE_MANAGER" && !showProfile)
    return <CentreOverview />;
  if (profile.role === "VOLUNTEER" && !showProfile)
    return <VolunteerOverview />;
  return (
    <PageEntrance>
      <PageHeader
        eyebrow={role.label}
        title={showProfile ? "My profile" : `Welcome, ${profile.displayName}.`}
        description={
          showProfile
            ? "Your campaign account and access details."
            : "Choose your next task."
        }
      />
      {showProfile ? (
        <Card className="mt-6 max-w-3xl space-y-5">
          <h2 className="text-lg font-semibold">Account details</h2>
          <InfoGrid
            items={[
              { label: "Name", value: profile.displayName },
              { label: "Role", value: role.label },
            ]}
          />
          <p className="text-sm/6 text-muted-foreground">
            Contact your campaign coordinator to change account access.
          </p>
          <RecordDetails
            title="Account references"
            items={[
              { label: "Account reference", value: profile.userId },
              { label: "Campaign", value: profile.campaignId },
              ...(profile.organizationId
                ? [
                    {
                      label: "Organization reference",
                      value: profile.organizationId,
                    },
                  ]
                : []),
            ]}
          />
        </Card>
      ) : (
        <>
          <section
            className="mt-6 grid gap-4 md:grid-cols-3"
            aria-label="Quick actions"
          >
            {tasks[profile.role].map(([path, title, description], index) => (
              <Card
                key={path}
                className="flex min-w-0 flex-col items-start gap-3"
              >
                <h2 className="text-lg/7 font-semibold">{title}</h2>
                <p className="text-sm/6 text-muted-foreground">{description}</p>
                <Link
                  className={buttonStyles(
                    index === 0 ? "primary" : "secondary",
                    "mt-auto",
                  )}
                  to={path}
                >
                  {title}
                </Link>
              </Card>
            ))}
          </section>
          {["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"].includes(
            profile.role,
          ) && <RoleDeliveryOverview />}
        </>
      )}
    </PageEntrance>
  );
}
