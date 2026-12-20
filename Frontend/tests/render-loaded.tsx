import type { ReactElement } from "react";
import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";

// Route modules are genuinely imported, never mocked. Await their completion
// before assertions that previously relied on all pages being eager imports.
export async function renderLoaded(element: ReactElement) {
  const result = render(element);
  for (let wave = 0; wave < 10; wave++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    if (
      !screen.queryByText("Loading page...", {
        selector: 'main[role="status"]',
      })
    )
      return result;
  }
  throw new Error("Route modules did not settle");
}
