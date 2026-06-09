"use client";

import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";

export interface SessionUser {
  id: string;
  email: string;
  totpEnabled: boolean;
  totpVerified: boolean;
  authenticated: boolean;
  needsSetup: boolean;
  needsVerify: boolean;
}

export interface SessionData {
  user: SessionUser;
}

interface ContextValue {
  data: SessionData | null;
  update: (data?: { totpCode?: string }) => Promise<SessionData | null>;
}

const SessionCtx = createContext<ContextValue>({
  data: null,
  update: async () => null,
});

export function SessionProvider({
  children,
  initialSession = null,
}: {
  children: ReactNode;
  initialSession?: SessionData | null;
}) {
  const [session, setSession] = useState<SessionData | null>(initialSession);

  async function update(
    data?: { totpCode?: string }
  ): Promise<SessionData | null> {
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data ?? {}),
      });
      if (!res.ok) return null;
      const next: SessionData = await res.json();
      setSession(next);
      return next;
    } catch {
      return null;
    }
  }

  return (
    <SessionCtx.Provider value={{ data: session, update }}>
      {children}
    </SessionCtx.Provider>
  );
}

export function useSession(): ContextValue {
  return useContext(SessionCtx);
}

/** Client-side sign-out: clears the session cookie then redirects. */
export async function signOut(opts?: { redirectTo?: string }) {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } finally {
    window.location.href = opts?.redirectTo ?? "/login";
  }
}
