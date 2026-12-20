// Dependency-free wire contracts shared by the Lambda and browser builds.
export const categories = ["BLANKET", "JACKET", "SWEATER", "SOCKS"] as const;
export const conditions = ["NEW", "GOOD"] as const;
export const donationStatuses = ["PLEDGED", "RECEIVED", "CANCELLED"] as const;
export type Category = (typeof categories)[number];
export const categoryUnits = {
  BLANKET: "blanket",
  JACKET: "jacket",
  SWEATER: "sweater",
  SOCKS: "pair",
} as const satisfies Record<Category, string>;
export interface PledgeRequest {
  centreId: string;
  category: Category;
  quantity: number;
  condition: (typeof conditions)[number];
}
export interface ReceivePledgeRequest {
  expectedVersion: number;
  actualQuantity: number;
}
export interface CancelPledgeRequest {
  expectedVersion: number;
}
export type WalkInRequest = Omit<PledgeRequest, "centreId">;
export interface PublicCentre {
  id: string;
  name: string;
  publicAddress: string;
  externalNavigationEligible?: boolean;
  latitude?: number;
  longitude?: number;
}
export interface DonationDto {
  id: string;
  centreId: string;
  origin: "PLEDGE" | "WALK_IN";
  category: Category;
  unit: (typeof categoryUnits)[Category];
  pledgedQty: number;
  receivedQty: number;
  condition: (typeof conditions)[number];
  status: (typeof donationStatuses)[number];
  version: number;
  createdAt: string;
  updatedAt: string;
  receivedAt?: string;
  cancelledAt?: string;
}
export interface ApiResponse<T> {
  success: true;
  data: T;
  requestId: string;
}
export interface ListResponse<T> extends ApiResponse<T[]> {
  meta: { nextCursor: string | null };
}
