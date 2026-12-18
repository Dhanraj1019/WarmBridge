import { useEffect, useRef, type ReactNode } from "react";
/** Native modal supplies focus trapping, Escape handling and focus restoration. */
export function ConfirmDialog({
  title,
  children,
  onClose,
  locked = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  locked?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirmation-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90svh] w-[calc(100%-32px)] max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-primary/50 sm:p-6"
    >
      <h2 id="confirmation-title" className="text-xl/7 font-semibold">
        {title}
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </dialog>
  );
}
