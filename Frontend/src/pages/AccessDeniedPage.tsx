import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAppSelector } from "../app/hooks";
import { roleDetails } from "../features/auth/profile";
import { StatePanel } from "../components/shared/StatePanel";
import { buttonStyles } from "../components/ui/buttonStyles";

export function AccessDeniedPage() {
  const profile = useAppSelector((state) => state.session.profile);
  return (
    <div className="mx-auto flex max-w-lg justify-center py-8">
      <StatePanel
        title="Access denied"
        icon={<ShieldAlert className="size-6" aria-hidden="true" />}
      >
        <p className="text-base/6 text-muted-foreground lg:text-sm/5.5">
          This workspace is available to a different campaign role.
        </p>
        <Link
          className={buttonStyles("primary", "mt-6")}
          to={profile ? roleDetails[profile.role].path : "/login"}
        >
          Go to my workspace
        </Link>
      </StatePanel>
    </div>
  );
}
