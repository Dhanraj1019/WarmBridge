import { lazy } from "react";
import { MemoryRouter } from "react-router-dom";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RouteContent } from "../src/app/RouteContent";

afterEach(cleanup);
it("shows an accessible loading state while a route chunk is pending", () => {
  const Pending = lazy(() => new Promise<{ default: () => null }>(() => {}));
  render(
    <MemoryRouter>
      <RouteContent>
        <Pending />
      </RouteContent>
    </MemoryRouter>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Loading page");
});
it("shows safe recovery controls when a chunk cannot load", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const Failed = lazy(() =>
    Promise.reject(new Error("Synthetic chunk failure")),
  );
  try {
    render(
      <MemoryRouter>
        <RouteContent>
          <Failed />
        </RouteContent>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This page could not be loaded",
    );
    expect(screen.getByRole("button", { name: "Reload page" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Return home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(
      screen.queryByText("Synthetic chunk failure"),
    ).not.toBeInTheDocument();
  } finally {
    spy.mockRestore();
  }
});
