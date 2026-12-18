import type { ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "../ui/Input";

export function PasswordInput({
  visible,
  onVisibilityChange,
  toggleName = "password",
  ...props
}: Omit<ComponentProps<typeof Input>, "type"> & {
  visible: boolean;
  onVisibilityChange: () => void;
  toggleName?: string;
}) {
  const label = `${visible ? "Hide" : "Show"} ${toggleName}`;
  return (
    <div className="relative">
      <Input
        className="pr-12"
        {...props}
        type={visible ? "text" : "password"}
      />
      <button
        type="button"
        className="absolute inset-y-0 right-0 grid min-h-11 w-11 place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:enabled:bg-secondary hover:enabled:text-foreground disabled:text-disabled-text"
        onClick={onVisibilityChange}
        disabled={props.disabled}
        aria-label={label}
        title={label}
        aria-pressed={visible}
        aria-controls={props.id}
      >
        {visible ? (
          <EyeOff size={19} aria-hidden="true" />
        ) : (
          <Eye size={19} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
