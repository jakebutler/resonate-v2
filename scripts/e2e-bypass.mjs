#!/usr/bin/env node
/**
 * Build the app and run the Playwright suite with the E2E auth bypass, using
 * the same placeholder values as the CI e2e job (.github/workflows/test.yml).
 *
 * The bypass needs NEXT_PUBLIC_CONVEX_URL to be exactly https://convex.test
 * (components/ConvexClientProvider.tsx), so the values are fixed here instead
 * of being inherited from a shell that points at a real dev deployment.
 *
 * Usage: npm run test:e2e:bypass [-- <playwright args>]
 *
 * This leaves a bypass build in .next. Run `npm run build` before using the
 * app or the authenticated spec again.
 */
import { spawnSync } from "node:child_process";
import process from "node:process";
import { pathToFileURL } from "node:url";

export function e2eBypassEnv(base) {
  const env = {
    ...base,
    NEXT_PUBLIC_CONVEX_URL: "https://convex.test",
    NEXT_PUBLIC_CONVEX_SITE_URL: "https://convex.test",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_Y2xlcmsuYWNjb3VudHMuZGV2JA==",
    CLERK_SECRET_KEY: "sk_test_ci_placeholder",
    // playwright.config.ts prefers the _DEV key, so it needs replacing too.
    CLERK_SECRET_KEY_DEV: "sk_test_ci_placeholder",
    CLERK_JWT_ISSUER_DOMAIN: "https://clerk.test",
    CORTEX_API_KEY: "test_key",
    GITHUB_TOKEN: "test_token",
    BLOG_REPO_OWNER: "test-owner",
    BLOG_REPO_NAME: "test-repo",
    BLOG_CONTENT_PATH: "content/posts",
    E2E_BYPASS_AUTH: "1",
    NEXT_PUBLIC_E2E_BYPASS_AUTH: "1",
    NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED: "1",
  };
  delete env.E2E_CLERK_USER_ID;
  // Always test the build made here, never a remote app.
  delete env.BASE_URL;
  return env;
}

function run(args, env) {
  const result = spawnSync("npm", args, { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = e2eBypassEnv(process.env);
  run(["run", "build"], env);
  run(["run", "test:e2e", "--", ...process.argv.slice(2)], env);
}
