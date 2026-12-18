import { useState } from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import {
  ClipboardList,
  Gift,
  MapPin,
  LayoutDashboard,
  LogOut,
  Menu,
  UserRound,
  X,
  PackageCheck,
  PackagePlus,
  Warehouse,
  ListChecks,
  FilePlus2,
} from "lucide-react";
import { Brand } from "../components/shared/Brand";
import { Button } from "../components/ui/Button";
import { Avatar } from "../components/ui/Avatar";
import { cn } from "../lib/cn";
import { useAppDispatch, useAppSelector } from "../app/hooks";
import { roleDetails } from "../features/auth/profile";
import { logOut } from "../features/auth/session";

export default function DashboardLayout() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const role = roleDetails[profile.role];
  return (
    <div className="min-h-svh bg-background lg:flex">
      <header className="flex h-16 items-center justify-between gap-4 border-b border-border bg-card px-4 sm:px-6 lg:hidden">
        <Brand />
        <Button
          variant="quiet"
          aria-label={open ? "Close navigation" : "Open navigation"}
          title={open ? "Close navigation" : "Open navigation"}
          className="size-12 px-0"
          aria-expanded={open}
          aria-controls="workspace-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </Button>
      </header>
      <aside
        className={cn(
          "flex-col bg-primary px-4 py-4 text-primary-foreground lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:overflow-y-auto lg:py-6 lg:pl-[max(16px,env(safe-area-inset-left))]",
          open ? "flex" : "hidden",
        )}
      >
        <div className="hidden lg:block">
          <Brand light />
        </div>
        <p className="mb-3 px-3 text-xs/4.5 text-sidebar-muted lg:mt-8">
          {role.label}
        </p>
        <nav
          className="grid gap-1 [&_a]:flex [&_a]:min-h-12 [&_a]:items-center [&_a]:gap-3 [&_a]:rounded-md [&_a]:border-l-2 [&_a]:border-transparent [&_a]:px-3 [&_a]:py-3 [&_a]:text-sm/5 [&_a]:text-sidebar-muted [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-150 [&_a:hover]:bg-primary-hover [&_a:hover]:text-primary-foreground [&_a:active]:bg-primary-active [&_a:focus-visible]:outline-primary-foreground [&_a[aria-current=page]]:border-accent [&_a[aria-current=page]]:bg-primary-hover [&_a[aria-current=page]]:text-primary-foreground"
          id="workspace-navigation"
          aria-label={`${role.label} navigation`}
        >
          <NavLink to={role.path} end onClick={() => setOpen(false)}>
            <LayoutDashboard
              size={20}
              className="shrink-0"
              aria-hidden="true"
            />
            Overview
          </NavLink>
          {profile.role === "ADMIN" && (
            <NavLink to="/admin/allocations" onClick={() => setOpen(false)}>
              <ListChecks size={20} aria-hidden="true" />
              Allocations
            </NavLink>
          )}
          {profile.role === "DONOR" && (
            <>
              <NavLink to="/donor/donate" onClick={() => setOpen(false)}>
                <Gift size={20} aria-hidden="true" />
                Donate
              </NavLink>
              <NavLink to="/donor/donations" onClick={() => setOpen(false)}>
                <ClipboardList size={20} aria-hidden="true" />
                My donations
              </NavLink>
              <NavLink
                to="/donor/collection-centres"
                onClick={() => setOpen(false)}
              >
                <MapPin size={20} aria-hidden="true" />
                Collection centres
              </NavLink>
            </>
          )}
          {profile.role === "CENTRE_MANAGER" && (
            <>
              <NavLink to="/centre/receive" onClick={() => setOpen(false)}>
                <PackageCheck size={20} aria-hidden="true" />
                Receive donations
              </NavLink>
              <NavLink to="/centre/walk-in" onClick={() => setOpen(false)}>
                <PackagePlus size={20} aria-hidden="true" />
                Walk-in donation
              </NavLink>
            </>
          )}
          {(profile.role === "CENTRE_MANAGER" || profile.role === "ADMIN") && (
            <NavLink
              to={`${role.path}/inventory`}
              onClick={() => setOpen(false)}
            >
              <Warehouse size={20} aria-hidden="true" />
              Inventory
            </NavLink>
          )}
          {(profile.role === "SHELTER_MANAGER" || profile.role === "ADMIN") && (
            <NavLink
              to={`${role.path}/requirements`}
              end={location.pathname === `${role.path}/requirements/new`}
              onClick={() => setOpen(false)}
            >
              <ListChecks size={20} aria-hidden="true" />
              Requirements
            </NavLink>
          )}
          {profile.role === "SHELTER_MANAGER" && (
            <NavLink
              to="/shelter/requirements/new"
              onClick={() => setOpen(false)}
            >
              <FilePlus2 size={20} aria-hidden="true" />
              New requirement
            </NavLink>
          )}
          {profile.role === "VOLUNTEER" && (
            <>
              <NavLink to="/volunteer/tasks" onClick={() => setOpen(false)}>
                <PackageCheck size={20} aria-hidden="true" />
                Available tasks
              </NavLink>
              <NavLink
                to="/volunteer/deliveries"
                onClick={() => setOpen(false)}
              >
                <ClipboardList size={20} aria-hidden="true" />
                My deliveries
              </NavLink>
            </>
          )}
          {(profile.role === "CENTRE_MANAGER" ||
            profile.role === "SHELTER_MANAGER") && (
            <NavLink
              to={`${role.path}/deliveries`}
              onClick={() => setOpen(false)}
            >
              <PackageCheck size={20} aria-hidden="true" />
              {profile.role === "CENTRE_MANAGER"
                ? "Outgoing deliveries"
                : "Incoming deliveries"}
            </NavLink>
          )}
          <NavLink to={`${role.path}/profile`} onClick={() => setOpen(false)}>
            <UserRound size={20} className="shrink-0" aria-hidden="true" />
            My profile
          </NavLink>
        </nav>
        <div className="mt-6 flex items-center gap-3 px-2 py-5 lg:mt-auto">
          <Avatar>{profile.displayName.slice(0, 1).toUpperCase()}</Avatar>
          <div className="min-w-0">
            <strong className="block text-sm/5 font-medium break-words">
              {profile.displayName}
            </strong>
            <span className="mt-1 block text-xs/4.5 text-sidebar-muted">
              {role.label}
            </span>
          </div>
        </div>
        <Button
          variant="inverse"
          className="w-full justify-start"
          onClick={async () => {
            await dispatch(logOut());
            navigate("/login", { replace: true });
          }}
        >
          <LogOut size={18} aria-hidden="true" />
          Sign out
        </Button>
      </aside>
      <div className="flex min-h-[calc(100svh-64px)] min-w-0 flex-1 flex-col lg:ml-60 lg:min-h-svh">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 sm:px-6 lg:px-8">
          <span className="text-sm/5 font-medium">{role.title}</span>
          <span className="hidden max-w-64 truncate text-xs/4.5 text-muted-foreground lg:block">
            {profile.displayName}
          </span>
        </header>
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1600px] min-w-0 p-4 sm:p-6 lg:p-8"
        >
          <Outlet />
        </main>
        <footer className="mt-auto px-4 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] text-xs/4.5 text-muted-foreground sm:px-6 lg:px-8">
          WarmBridge{" "}
          <span className="mx-1" aria-hidden="true">
            ·
          </span>{" "}
          Connecting warmth with those who need it most.
        </footer>
      </div>
    </div>
  );
}
