import { useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useNavigate,
  useLocation,
} from "react-router-dom";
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
  BarChart3,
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
      <header className="fixed inset-x-0 top-0 z-50 flex h-16 items-center justify-between gap-4 border-b border-border bg-card px-4 sm:px-6 lg:hidden">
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
          "fixed inset-x-0 top-32 bottom-0 z-30 min-h-0 max-h-[calc(100svh-8rem)] flex-col bg-primary px-4 py-4 text-primary-foreground lg:inset-y-0 lg:right-auto lg:left-0 lg:z-50 lg:flex lg:h-svh lg:max-h-none lg:w-60 lg:py-6 lg:pl-[max(16px,env(safe-area-inset-left))]",
          open ? "flex" : "hidden",
        )}
      >
        <div className="shrink-0">
          <div className="hidden lg:block">
            <Brand light />
          </div>
          <p className="mt-3 mb-3 px-3 text-xs/4.5 text-sidebar-muted lg:mt-8">
            {role.label}
          </p>
        </div>
        <nav
          className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto overscroll-contain [&_a]:flex [&_a]:min-h-12 [&_a]:items-center [&_a]:gap-3 [&_a]:rounded-md [&_a]:border-l-2 [&_a]:border-transparent [&_a]:px-3 [&_a]:py-3 [&_a]:text-sm/5 [&_a]:text-sidebar-muted [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-150 [&_a:hover]:bg-primary-hover [&_a:hover]:text-primary-foreground [&_a:active]:bg-primary-active [&_a:focus-visible]:outline-primary-foreground [&_a[aria-current=page]]:border-accent [&_a[aria-current=page]]:bg-primary-hover [&_a[aria-current=page]]:text-primary-foreground"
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
            <>
              <NavLink to="/admin/analytics" onClick={() => setOpen(false)}>
                <BarChart3 size={20} aria-hidden="true" />
                Analytics and Reports
              </NavLink>
              <NavLink to="/admin/allocations" onClick={() => setOpen(false)}>
                <ListChecks size={20} aria-hidden="true" />
                Allocations
              </NavLink>
              <NavLink
                to="/admin/collection-centres"
                onClick={() => setOpen(false)}
              >
                <MapPin size={20} aria-hidden="true" />
                Collection centres
              </NavLink>
              <NavLink to="/admin/shelters" onClick={() => setOpen(false)}>
                <Warehouse size={20} aria-hidden="true" />
                Shelters
              </NavLink>
              <NavLink to="/admin/volunteers" onClick={() => setOpen(false)}>
                <UserRound size={20} aria-hidden="true" />
                Volunteers
              </NavLink>
            </>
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
        </nav>
        <div className="shrink-0 pt-4">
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
        </div>
      </aside>
      <div className="flex min-h-svh min-w-0 flex-1 flex-col pt-32 lg:ml-60 lg:pt-16">
        <header className="fixed inset-x-0 top-16 z-40 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 sm:gap-4 sm:px-6 lg:top-0 lg:left-60 lg:px-8">
          <span
            className="min-w-0 flex-1 truncate text-sm/5 font-medium"
            title={role.title}
          >
            {role.title}
          </span>
          <div className="flex min-w-0 max-w-[55%] items-center gap-2 sm:max-w-[65%] sm:gap-3">
            <div className="min-w-0 text-right">
              <span
                className="block truncate text-sm/5 font-medium"
                title={profile.displayName}
              >
                {profile.displayName}
              </span>
              <span className="block truncate text-xs/4.5 text-muted-foreground">
                {role.label}
              </span>
            </div>
            <Link
              to={`${role.path}/profile`}
              aria-label="View my profile"
              onClick={() => setOpen(false)}
              className="grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Avatar>{profile.displayName.slice(0, 1).toUpperCase()}</Avatar>
            </Link>
          </div>
        </header>
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1600px] min-w-0 scroll-mt-32 p-4 sm:p-6 lg:scroll-mt-16 lg:p-8"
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
