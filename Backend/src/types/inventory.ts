import type { Category, categoryUnits } from "./donations.js";
export interface InventoryDto {
  centreId: string;
  category: Category;
  unit: (typeof categoryUnits)[Category];
  receivedTotal: number;
  available: number;
  reserved: number;
  inTransit: number;
  deliveredTotal: number;
  unaccountedQty: number;
  writtenOffTotal: number;
  version: number;
  updatedAt: string;
}
