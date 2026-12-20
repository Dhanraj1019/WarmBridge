import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { IncomingDeliveryCard } from "../src/features/shelter/IncomingDeliveryCard";
import {
  deliveryDtoSchema,
  type DeliveryDto,
} from "../src/features/deliveries/contracts";
import { stateLabels } from "../src/features/allocations/contracts";
import {
  incomingDelivery,
  incomingRows,
  incomingCentre,
  incomingShelter,
  incomingTime,
} from "./fixtures/shelter-incoming";
afterEach(cleanup);
function mount(row = incomingDelivery(), onSelect = vi.fn(), selected = false) {
  return render(
    <MemoryRouter>
      <IncomingDeliveryCard
        row={row}
        selected={selected}
        onSelect={row.state === "CANCELLED" ? undefined : onSelect}
      />
    </MemoryRouter>,
  );
}
it.each([
  "AVAILABLE",
  "ASSIGNED",
  "IN_TRANSIT",
  "AWAITING_VERIFICATION",
  "VERIFIED",
  "CANCELLED",
] as const)(
  "renders a compact, navigable %s summary with the existing status",
  (state) => {
    const row = incomingRows.find((row) => row.state === state)!;
    deliveryDtoSchema.parse(row);
    mount(row);
    const card = screen.getByRole("article");
    expect(
      within(card).getByRole("heading", { name: "Jackets" }),
    ).toBeVisible();
    expect(within(card).getByText(stateLabels[state])).toBeVisible();
    expect(card.querySelector(".incoming-allocated")).toHaveTextContent(
      "50 jackets allocated",
    );
    expect(within(card).getByText(incomingCentre.name)).toBeVisible();
    expect(
      within(card).getByRole("link", { name: "View delivery" }),
    ).toHaveAttribute("href", `/shelter/deliveries/${row.id}`);
    expect(card.querySelector("time")).toHaveAttribute(
      "datetime",
      incomingTime,
    );
    expect(
      within(card).queryByText(incomingCentre.publicAddress),
    ).not.toBeInTheDocument();
    expect(
      within(card).queryByText(incomingShelter.publicAddress),
    ).not.toBeInTheDocument();
    expect(within(card).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(
      within(card).queryByText("Reference details"),
    ).not.toBeInTheDocument();
    expect(
      within(card).queryByText(
        /Count and verify|Waiting for|physically received before|requirement fulfillment/i,
      ),
    ).not.toBeInTheDocument();
    expect(
      within(card).queryByRole("button", { name: /Select delivery/ }) !== null,
    ).toBe(state !== "CANCELLED");
  },
);
it.each([
  ["partial", 46, 4, "Pending review"],
  ["zero", 0, 50, "Pending review"],
  ["resolved", 48, 2, "Resolved discrepancy"],
] as const)(
  "retains actual received/missing quantities and only a compact discrepancy indicator for %s",
  (id, received, missing, label) => {
    const row = incomingRows.find((row) => row.id === id)!;
    mount(row);
    expect(
      screen.getByText("Verified received").nextElementSibling,
    ).toHaveTextContent(`${received} jackets`);
    expect(
      screen.getByText("Missing quantity").nextElementSibling,
    ).toHaveTextContent(`${missing} jackets`);
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByText(row.discrepancyReason!)).not.toBeInTheDocument();
    expect(
      screen.queryByText(row.resolutionNotes ?? "not-present"),
    ).not.toBeInTheDocument();
  },
);
it("does not show a missing-quantity warning for a fully received delivery", () => {
  mount(incomingRows.find((row) => row.id === "complete")!);
  expect(
    screen.getByText("Verified received").nextElementSibling,
  ).toHaveTextContent("50 jackets");
  expect(screen.queryByText("Missing quantity")).not.toBeInTheDocument();
  expect(screen.queryByText("No discrepancy")).not.toBeInTheDocument();
});
it("does not invent missing legacy receipt, dispatch or volunteer information", () => {
  const row = incomingDelivery({
    state: "VERIFIED",
    dispatchedQty: undefined,
    volunteerId: undefined,
    centre: undefined,
    shelter: undefined,
  });
  deliveryDtoSchema.parse(row);
  mount(row);
  expect(screen.queryByText("Verified received")).not.toBeInTheDocument();
  expect(screen.queryByText("Dispatched")).not.toBeInTheDocument();
  expect(screen.queryByText("Assigned volunteer")).not.toBeInTheDocument();
  expect(screen.queryByText("Missing quantity")).not.toBeInTheDocument();
  expect(screen.getByText("Centre centre-a")).toBeVisible();
  expect(
    screen.queryByText(/Not recorded|undefined|Unassigned/),
  ).not.toBeInTheDocument();
});
it("keeps provided dispatched quantities separate from receipt and allocation", () => {
  mount(incomingDelivery());
  expect(screen.getByText("Dispatched").nextElementSibling).toHaveTextContent(
    "50 jackets",
  );
  expect(screen.queryByText("Verified received")).not.toBeInTheDocument();
});
it("preserves the location-selection callback and accessible pressed state", async () => {
  const select = vi.fn();
  const row = incomingDelivery();
  const result = mount(row, select);
  const button = screen.getByRole("button", {
    name: /Select delivery awaiting-a for locations/,
  });
  expect(button).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(button);
  expect(select).toHaveBeenCalledTimes(1);
  result.rerender(
    <MemoryRouter>
      <IncomingDeliveryCard row={row} onSelect={select} selected />
    </MemoryRouter>,
  );
  expect(button).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("article")).toHaveAttribute("data-selected", "true");
});
it("uses shortened volunteer references and keeps long names complete without rendering addresses", () => {
  const volunteerId = "volunteer-" + "x".repeat(140);
  const name = "Collection centre " + "y".repeat(180);
  mount(incomingDelivery({ volunteerId, centre: { ...incomingCentre, name } }));
  expect(screen.getByText(name)).toBeVisible();
  expect(screen.queryByText(volunteerId)).not.toBeInTheDocument();
  expect(
    screen.getByText("Assigned volunteer").nextElementSibling?.textContent,
  ).toMatch(/^Volunteer .+…/);
});
it("retains correct pair units and escapes the existing detail-route identifier", () => {
  mount(
    incomingDelivery({
      id: "delivery / spaced",
      category: "SOCKS",
      unit: "pair",
    }),
  );
  expect(screen.getByRole("heading", { name: "Socks" })).toBeVisible();
  expect(document.querySelector(".incoming-allocated")).toHaveTextContent(
    "50 pairs allocated",
  );
  expect(screen.getByRole("link", { name: "View delivery" })).toHaveAttribute(
    "href",
    "/shelter/deliveries/delivery%20%2F%20spaced",
  );
});
it.each([
  "AVAILABLE",
  "ASSIGNED",
  "IN_TRANSIT",
  "AWAITING_VERIFICATION",
  "VERIFIED",
  "CANCELLED",
] as DeliveryDto["state"][])(
  "keeps semantic state styling local for %s",
  (state) => {
    mount(incomingRows.find((row) => row.state === state)!);
    const status = document.querySelector(
      `.incoming-state[data-state="${state}"] > span`,
    )!;
    expect(status).toHaveClass(
      state === "VERIFIED"
        ? "text-success"
        : state === "AWAITING_VERIFICATION"
          ? "text-warning"
          : ["AVAILABLE", "CANCELLED"].includes(state)
            ? "text-neutral"
            : "text-info",
    );
  },
);
