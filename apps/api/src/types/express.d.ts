import type { AuthenticatedUser } from "@pixelmart/shared";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      authUser?: AuthenticatedUser;
    }
  }
}

export {};
