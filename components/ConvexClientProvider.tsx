"use client";

import { createContext, useCallback, useContext, useMemo, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { localFixtureTokenUrl } from "@/lib/localFixtureAuth";

const MediaToken = createContext<((options: { template: "convex"; skipCache?: boolean }) => Promise<string | null>)>(async () => null);
export function usePostMediaToken() { return useContext(MediaToken); }
function ClerkMediaToken({ children }: { children: React.ReactNode }) {
  const { getToken } = useAuth();
  return <MediaToken.Provider value={getToken}>{children}</MediaToken.Provider>;
}
function FixtureMediaToken({ children }: { children: React.ReactNode }) {
  const { fetchAccessToken } = useE2EBypassAuth();
  return <MediaToken.Provider value={fetchAccessToken}>{children}</MediaToken.Provider>;
}

const FixtureTokenUrl = createContext<string | undefined>(undefined);

function useE2EBypassAuth() {
  const tokenUrl = useContext(FixtureTokenUrl);
  const fetchAccessToken = useCallback(async () => {
    if (!tokenUrl) {
      // The unsigned token is used only by intercepted .test WebSockets.
      if (process.env.NEXT_PUBLIC_CONVEX_URL !== "https://convex.test") return null;
      const now = Math.floor(Date.now() / 1000);
      return `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({sub:"fixture-editor",iat:now,exp:now+3600}))}.fixture`;
    }
    try {
      const response = await fetch(tokenUrl, { cache: "no-store", credentials: "omit", redirect: "error" });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (!body || typeof body !== "object" || !("token" in body) || typeof body.token !== "string" || body.token.length > 8192) return null;
      return body.token;
    } catch { return null; }
  }, [tokenUrl]);

  return useMemo(
    () => ({
      isLoading: false,
      isAuthenticated: true,
      fetchAccessToken,
    }),
    [fetchAccessToken]
  );
}

export function ConvexClientProvider({
  children,
  url,
  bypassAuth = false,
}: {
  children: React.ReactNode;
  url?: string;
  bypassAuth?: boolean;
}) {
  const clientRef = useRef<ConvexReactClient | null>(null);

  if (!url) {
    throw new Error("Missing required environment variable: NEXT_PUBLIC_CONVEX_URL");
  }

  if (!clientRef.current) {
    clientRef.current = new ConvexReactClient(url);
  }

  if (bypassAuth) {
    // Keep an auth-capable provider so `useConvexAuth` works under E2E bypass
    // (plain ConvexProvider throws during prerender of research/calendar).
    return (
      <FixtureTokenUrl.Provider value={localFixtureTokenUrl({
        runtime: process.env.NODE_ENV, bypass: bypassAuth, convexUrl: url,
        tokenUrl: process.env.NEXT_PUBLIC_VISUAL_FIXTURE_TOKEN_URL, vercel: Boolean(process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL),
      })}>
        <ConvexProviderWithAuth client={clientRef.current} useAuth={useE2EBypassAuth}>
          <FixtureMediaToken>{children}</FixtureMediaToken>
        </ConvexProviderWithAuth>
      </FixtureTokenUrl.Provider>
    );
  }

  return (
    <ConvexProviderWithClerk client={clientRef.current} useAuth={useAuth}>
      <ClerkMediaToken>{children}</ClerkMediaToken>
    </ConvexProviderWithClerk>
  );
}
