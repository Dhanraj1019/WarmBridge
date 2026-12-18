import { Navigate, Outlet } from "react-router-dom";
import { useAppSelector } from "../../app/hooks";
import type { Role } from "./profile";
import { SessionStatus } from "./SessionStatus";
import { AccessDeniedPage } from "../../pages/AccessDeniedPage";
import { roleDetails } from "./profile";

export function RegistrationGuard() {
  const session = useAppSelector((state) => state.session);
  if (session.status === "anonymous") return <Outlet />;
  if (session.status === "authenticated" && session.profile)
    return <Navigate to={roleDetails[session.profile.role].path} replace />;
  return <SessionStatus />;
}

export function AuthenticationGuard() {
  const session = useAppSelector((state) => state.session);
  if (session.status === "anonymous") return <Navigate to="/login" replace />;
  if (session.status !== "authenticated" || !session.profile)
    return <SessionStatus />;
  return <Outlet />;
}

export function RoleGuard({ role }: { role: Role }) {
  const profile = useAppSelector((state) => state.session.profile);
  return profile?.role === role ? <Outlet /> : <AccessDeniedPage />;
}
