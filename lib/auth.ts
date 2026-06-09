import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/totp";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";
import {
  SESSION_COOKIE_NAME,
  USE_SECURE_COOKIES,
  deriveFlags,
} from "@/lib/auth-shared";
import "@/lib/env"; // triggers env validation

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super("Too many login attempts. Try again later.");
    this.name = "RateLimitError";
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  trustHost: true,
  pages: { signIn: "/login" },
  cookies: {
    sessionToken: {
      name: SESSION_COOKIE_NAME,
      options: {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        secure: USE_SECURE_COOKIES,
      },
    },
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (raw) => {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;

        // Rate-limit by email: 5 attempts / 15 min.
        const rl = rateLimit(`login:${email.toLowerCase()}`, 5, 15 * 60 * 1000);
        if (!rl.allowed) throw new RateLimitError(rl.retryAfterSeconds);

        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
        });
        if (!user) return null;

        const ok = await bcrypt.compare(password, user.password);
        if (!ok) return null;

        // Successful password check clears the limiter for this identifier.
        resetRateLimit(`login:${email.toLowerCase()}`);

        return {
          id: user.id,
          email: user.email,
          totpEnabled: user.totpEnabled,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      // Initial sign-in: password verified, TOTP not yet satisfied.
      if (user) {
        token.uid = user.id as string;
        token.email = user.email ?? token.email;
        token.totpEnabled = Boolean(user.totpEnabled);
        token.totpVerified = false;
      }

      // Second factor / refresh via session.update().
      if (trigger === "update" && token.uid) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.uid },
        });
        if (dbUser) {
          token.totpEnabled = dbUser.totpEnabled;
          const code = (session as { totpCode?: string } | undefined)?.totpCode;
          if (code && dbUser.totpSecret && verifyToken(code, dbUser.totpSecret)) {
            token.totpVerified = true;
          }
        }
      }

      return token;
    },
    async session({ session, token }) {
      const flags = deriveFlags(
        Boolean(token.totpEnabled),
        Boolean(token.totpVerified)
      );
      session.user.id = token.uid;
      session.user.totpEnabled = Boolean(token.totpEnabled);
      session.user.totpVerified = Boolean(token.totpVerified);
      session.user.needsSetup = flags.needsSetup;
      session.user.needsVerify = flags.needsVerify;
      session.user.authenticated = flags.authenticated;
      return session;
    },
  },
});
