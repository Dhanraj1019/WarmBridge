import { ArrowUpRight, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { useAppSelector } from "../app/hooks";
import { roleDetails } from "../features/auth/profile";
import { Card } from "../components/ui/Card";
import { Separator } from "../components/ui/Separator";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";

export default function DashboardPage({
  showProfile = false,
}: {
  showProfile?: boolean;
}) {
  const profile = useAppSelector((state) => state.session.profile)!;
  const role = roleDetails[profile.role];
  return (
    <PageEntrance>
      {!showProfile &&
        ["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"].includes(
          profile.role,
        ) && (
          <Card className="mb-6 max-w-3xl">
            <h2 className="font-semibold">Delivery coordination</h2>
            <p className="mt-2 text-sm/6 text-muted-foreground">
              {profile.role === "VOLUNTEER"
                ? "Review available tasks, manage your assignments and submit arrival for shelter verification."
                : profile.role === "CENTRE_MANAGER"
                  ? "Review outgoing assignments and confirm exact physical pickup."
                  : "Review incoming deliveries and record actual physical receipt to update fulfillment."}
            </p>
            <Link
              className="mt-3 inline-flex min-h-11 items-center underline"
              to={
                profile.role === "VOLUNTEER"
                  ? "/volunteer/tasks"
                  : `${role.path}/deliveries`
              }
            >
              {profile.role === "VOLUNTEER"
                ? "View available tasks"
                : "Open delivery workspace"}
            </Link>
          </Card>
        )}
      <PageHeader
        eyebrow={role.label}
        title={showProfile ? "My profile" : `Welcome, ${profile.displayName}.`}
        description={
          showProfile
            ? "Your campaign account and access details."
            : "Thank you for being part of a warmer winter."
        }
      />
      {!showProfile && profile.role === "SHELTER_MANAGER" && (
        <Card className="mt-6 max-w-3xl">
          <h2 className="font-semibold">Your shelter needs</h2>
          <p className="mt-2 text-sm/6 text-muted-foreground">
            Set targets, review active allocations and track verified deliveries
            by category.
          </p>
          <div className="mt-3 flex flex-wrap gap-4">
            <Link
              className="inline-flex min-h-11 items-center underline"
              to="/shelter/requirements"
            >
              View requirements
            </Link>
            <Link
              className="inline-flex min-h-11 items-center underline"
              to="/shelter/requirements/new"
            >
              New requirement
            </Link>
          </div>
        </Card>
      )}
      {!showProfile && profile.role === "CENTRE_MANAGER" && (
        <div className="mt-6 grid max-w-5xl gap-4 md:grid-cols-3">
          {[
            [
              "/centre/receive",
              "Receive donations",
              "Find a pending pledge and confirm the usable quantity physically received.",
            ],
            [
              "/centre/walk-in",
              "Walk-in donation",
              "Record an unpledged physical donation at your assigned centre.",
            ],
            [
              "/centre/inventory",
              "Inventory",
              "See available stock separately from cumulative received totals.",
            ],
          ].map(([path, title, description]) => (
            <Card key={path}>
              <h2 className="font-semibold">
                <Link
                  className="inline-flex min-h-11 items-center underline"
                  to={path!}
                >
                  {title}
                </Link>
              </h2>
              <p className="mt-2 text-sm/6 text-muted-foreground">
                {description}
              </p>
            </Card>
          ))}
        </div>
      )}
      {!showProfile && profile.role === "ADMIN" && (
        <Card className="mt-6 max-w-3xl">
          <h2 className="font-semibold">
            <Link
              className="inline-flex min-h-11 items-center underline"
              to="/admin/inventory"
            >
              View campaign inventory
            </Link>
          </h2>
          <p className="mt-2 text-sm/6 text-muted-foreground">
            Read physical stock across registered centres. Stock changes
            originate from authorized physical receipts.
          </p>
          <Link
            className="mt-3 inline-flex min-h-11 items-center underline"
            to="/admin/allocations"
          >
            Plan and review allocations
          </Link>
        </Card>
      )}
      <Card className="mt-6 max-w-3xl" aria-labelledby="profile-card-title">
        <div className="mb-5 flex items-start gap-3 sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-md bg-secondary text-glacier">
            <UserRound size={20} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base/6 font-semibold" id="profile-card-title">
              {showProfile ? "Account details" : "Your account"}
            </h2>
            <p className="mt-1 text-xs/4.5 text-muted-foreground">
              Access provided by your campaign coordinator.
            </p>
          </div>
        </div>
        <Separator />
        <dl className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 [&_dt]:mb-1 [&_dt]:text-xs/4.5 [&_dt]:text-muted-foreground [&_dd]:text-base/6 [&_dd]:font-medium [&_dd]:break-words lg:[&_dd]:text-sm/5.5">
          <div>
            <dt>Name</dt>
            <dd>{profile.displayName}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{role.label}</dd>
          </div>
          <div>
            <dt>Campaign</dt>
            <dd>{profile.campaignId}</dd>
          </div>
          {profile.organizationId && (
            <div>
              <dt>Organization</dt>
              <dd>{profile.organizationId}</dd>
            </div>
          )}
        </dl>
        {!showProfile && (
          <Link
            className="mt-5 inline-flex min-h-12 items-center gap-2 text-sm/5 font-medium no-underline hover:underline lg:min-h-11"
            to={`${role.path}/profile`}
          >
            View my profile
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        )}
      </Card>
    </PageEntrance>
  );
}
