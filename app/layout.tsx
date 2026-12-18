import type { Metadata } from "next";
import { Forum, Geist } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexClientProvider } from "@/components/ConvexClientProvider";
import { isE2eAuthBypassEnabled } from "@/lib/e2eAuthBypass";
import "./globals.css";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

const forum = Forum({
  variable: "--font-forum-loaded",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Resonate",
  description: "Publishing schedule manager for Corvo Labs",
};

/** Matches CI so preview/branch builds can prerender without Vercel env injection. */
const CLERK_BUILD_PLACEHOLDER_KEY = "pk_test_Y2xlcmsuYWNjb3VudHMuZGV2JA==";
const CONVEX_BUILD_PLACEHOLDER_URL = "https://convex.test";

const vercelEnv = process.env.VERCEL_ENV?.trim();
const isVercelProduction = vercelEnv === "production";
const isNonProductionRuntime =
  !isVercelProduction && process.env.NODE_ENV !== "production";
const preferDevClerkKeys =
  vercelEnv === "preview" || vercelEnv === "development" || isNonProductionRuntime;

const configuredClerkPublishableKey =
  (preferDevClerkKeys
    ? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY_DEV ??
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
    : process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  )?.trim() || undefined;
const clerkPublishableKey =
  configuredClerkPublishableKey ??
  (isNonProductionRuntime ? CLERK_BUILD_PLACEHOLDER_KEY : undefined);
const configuredConvexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim() || undefined;
const convexUrl =
  configuredConvexUrl ??
  (isNonProductionRuntime ? CONVEX_BUILD_PLACEHOLDER_URL : undefined);
const bypassAuthForE2E = isE2eAuthBypassEnabled();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const app = (
    <html lang="en" className={cn("font-sans", geist.variable, forum.variable)}>
      <body className="antialiased">
        <ConvexClientProvider url={convexUrl} bypassAuth={bypassAuthForE2E}>
          {children}
        </ConvexClientProvider>
      </body>
    </html>
  );

  if (bypassAuthForE2E) {
    return app;
  }

  if (!clerkPublishableKey) {
    throw new Error(
      "Missing required environment variable: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"
    );
  }

  return (
    <ClerkProvider publishableKey={clerkPublishableKey}>
      {app}
    </ClerkProvider>
  );
}
