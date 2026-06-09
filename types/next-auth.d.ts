import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      totpEnabled: boolean;
      totpVerified: boolean;
      needsSetup: boolean;
      needsVerify: boolean;
      authenticated: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    totpEnabled?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid: string;
    totpEnabled: boolean;
    totpVerified: boolean;
  }
}
