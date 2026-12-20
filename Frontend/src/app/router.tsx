import { lazy } from "react";
import { RouteContent } from "./RouteContent";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { useAppSelector } from "./hooks";
import {
  AuthenticationGuard,
  RoleGuard,
  RegistrationGuard,
} from "../features/auth/guards";
import { roleDetails, type Role } from "../features/auth/profile";
import { SessionStatus } from "../features/auth/SessionStatus";
import DashboardLayout from "../layouts/DashboardLayout";
const DashboardPage = lazy(() => import("../pages/DashboardPage"));
const AnalyticsPage = lazy(() => import("../pages/AnalyticsPage"));
import LoginPage from "../pages/LoginPage";
import LandingPage from "../pages/LandingPage";
const AdminOrganizationsPage = lazy(
  () => import("../pages/AdminOrganizationsPage"),
);
const AdminVolunteersPage = lazy(() => import("../pages/AdminVolunteersPage"));
const ManagementOperationPage = lazy(() =>
  import("../features/management/ManagementPanels").then((module) => ({
    default: module.ManagementOperationPage,
  })),
);
const ManagementOperationsPage = lazy(() =>
  import("../features/management/ManagementPanels").then((module) => ({
    default: module.ManagementOperationsPage,
  })),
);
const SignupPage = lazy(() => import("../pages/SignupPage"));
const VerifyEmailPage = lazy(() => import("../pages/VerifyEmailPage"));
import { AccessDeniedPage } from "../pages/AccessDeniedPage";
const CollectionCentresPage = lazy(
  () => import("../pages/CollectionCentresPage"),
);
const DonationFormPage = lazy(() => import("../pages/DonationFormPage"));
const DonationsPage = lazy(() => import("../pages/DonationsPage"));
const DonationDetailPage = lazy(() => import("../pages/DonationDetailPage"));
const CentreDonationsPage = lazy(() => import("../pages/CentreDonationsPage"));
const ReceiveDonationPage = lazy(() => import("../pages/ReceiveDonationPage"));
const WalkInPage = lazy(() => import("../pages/WalkInPage"));
const InventoryPage = lazy(() => import("../pages/InventoryPage"));
const RequirementsPage = lazy(() => import("../pages/RequirementsPage"));
const RequirementFormPage = lazy(() => import("../pages/RequirementFormPage"));
const RequirementDetailPage = lazy(
  () => import("../pages/RequirementDetailPage"),
);
const AllocationsPage = lazy(() => import("../pages/AllocationsPage"));
const DeliveriesPage = lazy(() => import("../pages/DeliveriesPage"));
const DeliveryDetailPage = lazy(() => import("../pages/DeliveryDetailPage"));
function DeliveryRoute() {
  const { id } = useParams();
  return <DeliveryDetailPage key={id} />;
}
function RequirementRoute({ edit = false }: { edit?: boolean }) {
  const { id } = useParams();
  return <RequirementDetailPage key={`${id}:${edit}`} edit={edit} />;
}
function ReceiveRoute() {
  const { id } = useParams();
  return <ReceiveDonationPage key={id} />;
}
function DonorDonationRoute() {
  const { id } = useParams();
  return <DonationDetailPage key={id} />;
}

function HomeRedirect() {
  const session = useAppSelector((state) => state.session);
  if (session.status === "anonymous") return <LandingPage />;
  if (!session.profile || session.status !== "authenticated")
    return <SessionStatus />;
  return <Navigate to={roleDetails[session.profile.role].path} replace />;
}

export function AppRoutes() {
  return (
    <RouteContent>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/collection-centres"
          element={<CollectionCentresPage publicPage />}
        />
        <Route element={<RegistrationGuard />}>
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Route>
        <Route path="/" element={<HomeRedirect />} />
        <Route element={<AuthenticationGuard />}>
          <Route element={<DashboardLayout />}>
            <Route element={<RoleGuard role="VOLUNTEER" />}>
              <Route
                path="/volunteer/tasks"
                element={<DeliveriesPage available />}
              />
              <Route
                path="/volunteer/deliveries"
                element={<DeliveriesPage />}
              />
              <Route
                path="/volunteer/deliveries/:id"
                element={<DeliveryRoute />}
              />
            </Route>
            <Route element={<RoleGuard role="SHELTER_MANAGER" />}>
              <Route path="/shelter/deliveries" element={<DeliveriesPage />} />
              <Route
                path="/shelter/deliveries/:id"
                element={<DeliveryRoute />}
              />
              <Route
                path="/shelter/requirements"
                element={<RequirementsPage />}
              />
              <Route
                path="/shelter/requirements/new"
                element={<RequirementFormPage />}
              />
              <Route
                path="/shelter/requirements/:id"
                element={<RequirementRoute />}
              />
              <Route
                path="/shelter/requirements/:id/edit"
                element={<RequirementRoute edit />}
              />
            </Route>
            <Route element={<RoleGuard role="CENTRE_MANAGER" />}>
              <Route path="/centre/deliveries" element={<DeliveriesPage />} />
              <Route
                path="/centre/deliveries/:id"
                element={<DeliveryRoute />}
              />
              <Route path="/centre/receive" element={<CentreDonationsPage />} />
              <Route path="/centre/receive/:id" element={<ReceiveRoute />} />
              <Route path="/centre/walk-in" element={<WalkInPage />} />
              <Route path="/centre/inventory" element={<InventoryPage />} />
            </Route>
            <Route element={<RoleGuard role="ADMIN" />}>
              <Route path="/admin/analytics" element={<AnalyticsPage />} />
              <Route path="/admin/deliveries/:id" element={<DeliveryRoute />} />
              <Route path="/admin/allocations" element={<AllocationsPage />} />
              <Route
                path="/admin/requirements"
                element={<RequirementsPage />}
              />
              <Route
                path="/admin/requirements/:id"
                element={<RequirementRoute />}
              />
              <Route path="/admin/inventory" element={<InventoryPage />} />
              {["", "/new", "/:id", "/:id/edit"].map((suffix) => (
                <Route
                  key={`centres${suffix}`}
                  path={`/admin/collection-centres${suffix}`}
                  element={
                    <AdminOrganizationsPage key="CENTRE" type="CENTRE" />
                  }
                />
              ))}
              {["", "/new", "/:id", "/:id/edit"].map((suffix) => (
                <Route
                  key={`shelters${suffix}`}
                  path={`/admin/shelters${suffix}`}
                  element={
                    <AdminOrganizationsPage key="SHELTER" type="SHELTER" />
                  }
                />
              ))}
              {["", "/new", "/:id", "/:id/edit"].map((suffix) => (
                <Route
                  key={`volunteers${suffix}`}
                  path={`/admin/volunteers${suffix}`}
                  element={<AdminVolunteersPage />}
                />
              ))}
              <Route
                path="/admin/management-operations/:id"
                element={<ManagementOperationPage />}
              />
              <Route
                path="/admin/management-operations"
                element={<ManagementOperationsPage />}
              />
            </Route>
            <Route element={<RoleGuard role="DONOR" />}>
              <Route path="/donor/donate" element={<DonationFormPage />} />
              <Route path="/donor/donations" element={<DonationsPage />} />
              <Route
                path="/donor/donations/:id"
                element={<DonorDonationRoute />}
              />
              <Route
                path="/donor/collection-centres"
                element={<CollectionCentresPage />}
              />
            </Route>
            {(Object.keys(roleDetails) as Role[]).map((role) => (
              <Route key={role} element={<RoleGuard role={role} />}>
                <Route
                  path={roleDetails[role].path}
                  element={<DashboardPage />}
                />
                <Route
                  path={`${roleDetails[role].path}/profile`}
                  element={<DashboardPage showProfile />}
                />
              </Route>
            ))}
            <Route path="*" element={<AccessDeniedPage />} />
          </Route>
        </Route>
      </Routes>
    </RouteContent>
  );
}
