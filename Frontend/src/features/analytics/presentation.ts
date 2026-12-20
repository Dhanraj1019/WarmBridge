import { categoryLabel } from "../donations/contracts";
import { categories } from "../../../../Backend/src/types/donations";
export const number = (value: number | null) =>
  value === null
    ? "Unavailable"
    : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(
        value,
      );
export const title = (value: string) =>
  categories.includes(value as (typeof categories)[number])
    ? categoryLabel(value as (typeof categories)[number])
    : value
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/^./, (c) => c.toUpperCase());
