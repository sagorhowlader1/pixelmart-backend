import type { UserRole } from "../constants/auth.js";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: UserRole;
  blocked: boolean;
}
