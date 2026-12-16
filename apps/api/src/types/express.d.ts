import type { Role } from "@prisma/client";

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  branchId: string | null;
  branch: {
    id: string;
    code: string;
    name: string;
  } | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
