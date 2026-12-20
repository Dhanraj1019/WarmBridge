import type { Role } from "./profile";

interface DemoAccount {
  role: Role;
  email: string;
  description: string;
  // Only publishable demo credentials belong here; browser code is public.
  password: string;
}

export const demoAccounts: readonly DemoAccount[] = [
  {
    role: "DONOR",
    email: "donor@warmbridge.example.com",
    password: "Donor@11111111Donor",
    description: "Give essentials",
  },
  {
    role: "CENTRE_MANAGER",
    email: "centre@wrambridge.example.com",
    password: "Centre@11111111Centre",
    description: "Manage donations",
  },
  {
    role: "SHELTER_MANAGER",
    email: "shelter@warmbridge.example.com",
    password: "Shelter@11111111Shelter",
    description: "Request supplies",
  },
  {
    role: "VOLUNTEER",
    email: "volunteer@warmbridge.example.com",
    password: "Volunteer@11111111Volunteer",
    description: "Deliver warmth",
  },
  {
    role: "ADMIN",
    email: "admin@warmbridge.example.com",
    password: "Admin@11111111Admin",
    description: "Coordinate the campaign",
  },
];
