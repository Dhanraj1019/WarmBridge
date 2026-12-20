import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LocationDetails } from "../src/features/locations/LocationDetails";
import { ProposalLocations } from "../src/features/allocations/ProposalLocations";
import { straightLineDistance } from "../src/features/locations/location";
import type { AllocationProposal } from "../src/features/allocations/contracts";
const location = {
  id: "centre-a",
  name: "Public centre",
  publicAddress: "10 Public Road",
  latitude: 0,
  longitude: 0,
};
afterEach(cleanup);
describe("provider-independent location presentation", () => {
  it("shows the authorized name/address and explicit external directions without a map", () => {
    const { container } = render(
      <LocationDetails location={location} label="Collection centre" />,
    );
    expect(screen.getByText(location.name)).toBeVisible();
    expect(screen.getByText(location.publicAddress)).toBeVisible();
    const link = screen.getByRole("link", {
      name: "Directions to collection centre",
    });
    expect(
      new URL(link.getAttribute("href")!).searchParams.get("destination"),
    ).toBe("0,0");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      container.querySelector("canvas, svg, .wb-map, .map-workspace-grid"),
    ).toBeNull();
  });
  it("keeps a missing-coordinate address usable without fabricating a position", () => {
    render(
      <LocationDetails
        location={{
          id: "centre-a",
          name: location.name,
          publicAddress: location.publicAddress,
        }}
        label="Collection centre"
      />,
    );
    expect(
      screen.getByText("Coordinates unavailable. Use the listed address."),
    ).toBeVisible();
    expect(screen.getByText(location.publicAddress)).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("allows explicitly public address navigation but suppresses synthetic destinations", () => {
    const { rerender } = render(
      <LocationDetails
        location={{
          id: "centre-a",
          name: location.name,
          publicAddress: location.publicAddress,
        }}
        label="Collection centre"
        publicAddress
      />,
    );
    expect(
      new URL(screen.getByRole("link").getAttribute("href")!).searchParams.get(
        "destination",
      ),
    ).toBe(location.publicAddress);
    rerender(
      <LocationDetails
        location={{ ...location, name: "Synthetic demonstration centre" }}
        label="Collection centre"
        publicAddress
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Demo location: external directions are disabled/),
    ).toBeVisible();
  });
  it("does not invent absent authorized location details", () => {
    render(<LocationDetails label="Destination shelter" />);
    expect(
      screen.getByText(/Authorized location details unavailable/),
    ).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it.each([null, 0, 6.6])(
    "preserves straight-line distance %s in read-only proposals",
    (distanceKm) => {
      const proposal: AllocationProposal = {
        centreId: "centre-a",
        shelterId: "shelter-a",
        requirementId: "req-a",
        expectedInventoryVersion: 1,
        expectedRequirementVersion: 1,
        category: "JACKET",
        unit: "jacket",
        quantity: 50,
        urgency: "HIGH",
        distanceKm,
        reason: "Existing planner reason",
        centre: location,
        shelter: { ...location, id: "shelter-a", name: "Synthetic shelter" },
      };
      render(
        <MemoryRouter>
          <ProposalLocations proposal={proposal} />
        </MemoryRouter>,
      );
      expect(
        screen.getByText(
          new RegExp(straightLineDistance(distanceKm).replaceAll(".", "\\.")),
        ),
      ).toBeVisible();
      expect(screen.getByText(/Inventory has not been reserved/)).toBeVisible();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );
  it("keeps the deleted maps directory absent and allows Mapbox only in the administrator form picker", () => {
    expect(existsSync("src/features/maps")).toBe(false);
    function sources(path: string): string[] {
      return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(join(path, entry.name))
          : /\.(tsx?|css)$/.test(entry.name)
            ? [join(path, entry.name)]
            : [],
      );
    }
    for (const file of sources("src")) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /features\/maps|\.\.\/maps\/|from ["'](?:leaflet|react-leaflet)|tile\.openstreetmap|nominatim|map-workspace|wb-map/,
      );
      if (
        file !== join("src", "features", "locations", "LocationMapPicker.tsx")
      )
        expect(readFileSync(file, "utf8"), file).not.toMatch(
          /(?:from\s*|import\s*\()["']mapbox-gl/,
        );
    }
  });
});
