# Changelog

Append-only session log for repository-level updates. Each documentation refresh should add one new entry at the bottom. Historical entries retain their original author-session timestamps when integrated from parallel branches; their append position does not establish release chronology.

## 03/16/2026 00:42:14 PDT

### Summary

- Refreshed `docs/spec.md` against the current codebase instead of the previous docs snapshot.
- Recorded the active auth/env hardening work and docs-update automation in the handoff docs.
- Preserved append-only changelog behavior while leaving non-doc work untouched.

### Staged Changes

- No staged changes were present during this documentation pass.

### Working Tree Snapshot

-  M app/layout.tsx
-  M convex/auth.config.ts
-  M package.json
- ?? .codex/
- ?? .githooks/
- ?? docs/changelog.md
- ?? docs/project-status.md
- ?? docs/spec.md
- ?? scripts/install-git-hooks.sh
- ?? scripts/update-docs.mjs

### Branch

- main

## 03/16/2026 01:04:35 PDT

### Summary

- Refreshed the living docs against the current codebase and kept `docs/spec.md` high-level.
- Recorded the stricter Clerk and Convex environment requirements now present in the in-flight auth wiring.
- Captured the new docs automation and pre-commit hook work in the handoff docs without touching non-doc files.

### Staged Changes

- A	.codex/prompts/documentation-subagent.md
- A	.githooks/pre-commit
- A	docs/changelog.md
- A	docs/project-status.md
- A	docs/spec.md
- M	package.json
- A	scripts/install-git-hooks.sh
- A	scripts/update-docs.mjs

### Working Tree Snapshot

- A  .codex/prompts/documentation-subagent.md
- A  .githooks/pre-commit
-  M app/layout.tsx
-  M convex/auth.config.ts
- A  docs/changelog.md
- AM docs/project-status.md
- A  docs/spec.md
- M  package.json
- A  scripts/install-git-hooks.sh
- A  scripts/update-docs.mjs

### Branch

- main

## 03/16/2026 01:29:04 PDT

### Summary

- Repaired the production Clerk-to-Convex auth path by aligning the app and Convex auth config with explicit environment-driven values.
- Verified the production app now points at the Convex prod deployment instead of the old shared dev target.
- Ran the historical content backfill against Convex production and confirmed the published Corvo Labs archive is present there.

### Staged Changes

- No staged changes were present when the docs refresh ran.

### Working Tree Snapshot

-  M app/layout.tsx
-  M convex/auth.config.ts

### Branch

- main

## 03/16/2026 01:30:02 PDT

### Summary

- Finalized the production auth recovery by aligning Clerk, Convex, and Vercel around explicit environment-driven config.
- Confirmed the production app now points at the Convex prod deployment and no longer depends on placeholder layout defaults.
- Verified the historical content backfill is present in Convex prod and documented the remaining repo cleanup as a source-control task.

### Staged Changes

- M	app/layout.tsx
- M	convex/auth.config.ts
- M	docs/changelog.md
- M	docs/project-status.md
- M	docs/spec.md

### Working Tree Snapshot

- M  app/layout.tsx
- M  convex/auth.config.ts
- M  docs/changelog.md
- M  docs/project-status.md
- M  docs/spec.md

### Branch

- main

## 04/09/2026 01:03:39 PDT

### Summary

- Refreshed the living docs against the current `feature/fullscreen-editor` working tree and staged changes.
- Kept `docs/spec.md` high-level while documenting the new `/editor/[id]` fullscreen editor, its autosave-first create flow, and the fact that it still coexists with the older modal editors.
- Replaced the project handoff with the current branch state, open risks, and next pickup points for the fullscreen editor work.

### Staged Changes

- A	app/editor/[id]/page.tsx
- A	components/FullScreenEditor/FullScreenEditor.tsx
- A	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A	components/TiptapEditor/TiptapEditor.tsx
- A	components/TiptapEditor/Toolbar.tsx
- A	docs/plans/2026-04-09-fullscreen-editor-implementation-plan.md
- A	docs/plans/2026-04-09-ppg-flow-implementation-plan.md
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- A  app/editor/[id]/page.tsx
- A  components/FullScreenEditor/FullScreenEditor.tsx
- A  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A  components/TiptapEditor/TiptapEditor.tsx
- A  components/TiptapEditor/Toolbar.tsx
- A  docs/plans/2026-04-09-fullscreen-editor-implementation-plan.md
- A  docs/plans/2026-04-09-ppg-flow-implementation-plan.md
-  M docs/project-status.md
- M  package-lock.json
- M  package.json

### Branch

- feature/fullscreen-editor

## 04/09/2026 01:09:56 PDT

### Summary

- Refreshed the living docs for the current `feature/fullscreen-editor` working tree after the new editor copilot sidebar was staged.
- Kept `docs/spec.md` high-level while documenting the fullscreen editor's resizable AI panel, model selection, and the still-unwired text-selection/apply-suggestion path.
- Replaced the handoff doc with the latest pickup guidance centered on wiring editor selection into the sidebar and deciding whether accepted AI output should patch the document.

### Staged Changes

- A	components/EditorChat/EditorChat.tsx
- A	components/EditorChat/__tests__/EditorChat.test.tsx
- M	components/FullScreenEditor/FullScreenEditor.tsx
- A	components/FullScreenEditor/ResizeHandle.tsx
- M	components/TiptapEditor/TiptapEditor.tsx

### Working Tree Snapshot

- A  components/EditorChat/EditorChat.tsx
- A  components/EditorChat/__tests__/EditorChat.test.tsx
- M  components/FullScreenEditor/FullScreenEditor.tsx
- A  components/FullScreenEditor/ResizeHandle.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  docs/project-status.md

### Branch

- feature/fullscreen-editor

## 04/09/2026 01:19:23 PDT

### Summary

- Refreshed the living docs against the current `feature/fullscreen-editor` working tree after the fullscreen editor picked up metadata controls and a PR-based publish path.
- Kept `docs/spec.md` high-level while documenting the new scheduling and SEO metadata, the GitHub PR handoff model, and the non-obvious gaps that are still easy to miss in the current editor flow.
- Replaced the project handoff with the latest pickup guidance centered on aligning publish output, metadata persistence, and the remaining incomplete editor integrations.

### Staged Changes

- M	app/api/publish/route.ts
- M	components/FullScreenEditor/FullScreenEditor.tsx
- A	components/FullScreenEditor/MetadataBar.tsx
- M	components/FullScreenEditor/ResizeHandle.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A	components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	convex/posts.ts
- M	convex/schema.ts
- M	lib/github.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- M  app/api/publish/route.ts
- M  components/FullScreenEditor/FullScreenEditor.tsx
- A  components/FullScreenEditor/MetadataBar.tsx
- M  components/FullScreenEditor/ResizeHandle.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A  components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- MM components/TiptapEditor/TiptapEditor.tsx
- M  convex/posts.ts
- M  convex/schema.ts
- M  docs/project-status.md
- M  lib/github.ts
- M  package-lock.json
- M  package.json

### Branch

- feature/fullscreen-editor

## 04/09/2026 09:00:10 PDT

### Summary

- Refreshed the living docs against the current `feature/fullscreen-editor` state after the fullscreen editor hardening work landed and blog entry points on `/` were routed into `/editor/[id]`.
- Kept `docs/spec.md` high-level while tightening the non-obvious behavior around queued autosave, publish-before-first-save protection, selection-aware AI rewrites, and the PR handoff model.
- Replaced the handoff doc with the latest pickup guidance, explicitly separating committed fullscreen-editor behavior from the two non-doc local changes still present in the working tree.

### Staged Changes

- M	components/EditorChat/EditorChat.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx

### Working Tree Snapshot

- M  components/EditorChat/EditorChat.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
-  M docs/project-status.md

### Branch

- feature/fullscreen-editor

## 04/09/2026 08:55:59 PDT

### Summary

- Refreshed the living docs for the current `feature/fullscreen-editor` working tree after the editor picked up queued autosave, selection-aware rewrite acceptance, dashboard routing into the fullscreen blog editor, and tighter publish/image handling.
- Kept `docs/spec.md` high-level while documenting the new cross-file behavior that is easy to miss: blog actions now route from the dashboard into `/editor/[id]`, publish sends Markdown plus validated metadata, and autosave now serializes overlapping writes instead of racing them.
- Replaced the handoff doc with the latest pickup guidance for the staged fullscreen-editor work without touching non-doc files.

### Staged Changes

- M	app/__tests__/page.test.tsx
- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	app/page.tsx
- M	components/EditorChat/EditorChat.tsx
- M	components/EditorChat/__tests__/EditorChat.test.tsx
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/MetadataBar.tsx
- M	components/FullScreenEditor/ResizeHandle.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	components/TiptapEditor/Toolbar.tsx
- M	lib/__tests__/imageOptimize.test.ts
- M	lib/imageOptimize.ts

### Working Tree Snapshot

- M  app/__tests__/page.test.tsx
- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- M  app/page.tsx
- M  components/EditorChat/EditorChat.tsx
- M  components/EditorChat/__tests__/EditorChat.test.tsx
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/MetadataBar.tsx
- M  components/FullScreenEditor/ResizeHandle.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  components/TiptapEditor/Toolbar.tsx
- M  lib/__tests__/imageOptimize.test.ts
- M  lib/imageOptimize.ts

### Branch

- feature/fullscreen-editor

## 04/09/2026 01:47:24 PDT

### Summary

- Refreshed the living docs against the current `feature/fullscreen-editor` working tree after the editor picked up image upload, image tray, hero-image selection, and publish-path adjustments.
- Kept `docs/spec.md` high-level while documenting the split image flow across Tiptap HTML, Convex storage, and GitHub frontmatter, plus the still-easy-to-miss publish status mismatch.
- Replaced the handoff doc with the latest pickup guidance centered on validating the image workflow and finishing the remaining editor-to-publish alignment work.

### Staged Changes

- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A	components/ImageTray/ImageTray.tsx
- A	components/ImageTray/__tests__/ImageTray.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	components/TiptapEditor/Toolbar.tsx
- M	lib/__tests__/github.test.ts
- A	lib/__tests__/imageOptimize.test.ts
- M	lib/github.ts
- A	lib/imageOptimize.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A  components/ImageTray/ImageTray.tsx
- A  components/ImageTray/__tests__/ImageTray.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  components/TiptapEditor/Toolbar.tsx
- M  docs/project-status.md
- M  lib/__tests__/github.test.ts
- A  lib/__tests__/imageOptimize.test.ts
- M  lib/github.ts
- A  lib/imageOptimize.ts
- M  package-lock.json
- M  package.json

### Branch

- feature/fullscreen-editor

## 04/09/2026 08:42:46 PDT

### Summary

- Refreshed the living docs against the current `feature/fullscreen-editor` working tree after the fullscreen editor picked up real text-selection handoff into the AI sidebar and in-editor suggestion acceptance.
- Kept `docs/spec.md` high-level while documenting the now-wired Ask-AI flow, the still-easy-to-miss overwrite confirmation behavior, and the remaining split between editor UI state and actual ProseMirror selection state.
- Replaced the handoff doc with the latest pickup guidance centered on hardening the selection-rewrite path and validating the current editor changes before the next commit attempt.

### Staged Changes

- M	app/editor/[id]/page.tsx
- M	components/EditorChat/EditorChat.tsx
- M	components/EditorChat/__tests__/EditorChat.test.tsx
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx

### Working Tree Snapshot

- M  app/editor/[id]/page.tsx
- M  components/EditorChat/EditorChat.tsx
- M  components/EditorChat/__tests__/EditorChat.test.tsx
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx

### Branch

- feature/fullscreen-editor

## 04/09/2026 11:11:27 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 11:20:48 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/TiptapEditor/TiptapEditor.tsx
- A	components/TiptapEditor/__tests__/TiptapEditor.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/TiptapEditor/TiptapEditor.tsx
- A  components/TiptapEditor/__tests__/TiptapEditor.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 12:20:49 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/MetadataBar.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	components/TiptapEditor/__tests__/TiptapEditor.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/MetadataBar.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  components/TiptapEditor/__tests__/TiptapEditor.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 13:48:15 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	components/TiptapEditor/__tests__/TiptapEditor.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  components/TiptapEditor/__tests__/TiptapEditor.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 13:59:26 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/MetadataBar.tsx
- M	components/FullScreenEditor/__tests__/MetadataBar.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/FullScreenEditor/MetadataBar.tsx
- M  components/FullScreenEditor/__tests__/MetadataBar.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 14:13:59 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.github/workflows/test.yml

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  .github/workflows/test.yml
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 14:16:32 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.github/workflows/test.yml

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  .github/workflows/test.yml
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 16:17:48 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/TiptapEditor/Toolbar.tsx
- A	components/TiptapEditor/__tests__/Toolbar.test.tsx

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/TiptapEditor/Toolbar.tsx
- A  components/TiptapEditor/__tests__/Toolbar.test.tsx
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/09/2026 16:40:14 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.github/workflows/test.yml
- M	playwright.config.ts
- M	proxy.ts

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  .github/workflows/test.yml
-  M package-lock.json
-  M package.json
- M  playwright.config.ts
- M  proxy.ts
-  M scripts/update-docs.mjs
- ?? playwright-report/
- ?? test-results/

### Branch

- feature/fullscreen-editor

## 04/09/2026 18:50:46 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.github/workflows/test.yml

### Working Tree Snapshot

-  M .githooks/pre-commit
- M  .github/workflows/test.yml
-  M package-lock.json
-  M package.json
-  M scripts/update-docs.mjs
- ?? playwright-report/
- ?? test-results/

### Branch

- feature/fullscreen-editor

## 04/09/2026 19:02:21 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.githooks/pre-commit
- A	.githooks/pre-commit.local.example
- M	.gitignore
- M	package.json
- M	scripts/update-docs.mjs

### Working Tree Snapshot

- M  .githooks/pre-commit
- A  .githooks/pre-commit.local.example
- M  .gitignore
-  M package-lock.json
- M  package.json
- M  scripts/update-docs.mjs

### Branch

- feature/fullscreen-editor

## 04/12/2026 01:10:56 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.env.local.example
- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/MetadataBar.tsx
- M	components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- M	convex/posts.ts
- M	convex/schema.ts
- M	lib/__tests__/github.test.ts
- A	lib/__tests__/imageAlt.test.ts
- M	lib/__tests__/imageOptimize.test.ts
- M	lib/github.ts
- A	lib/imageAlt.ts
- M	lib/imageOptimize.ts

### Working Tree Snapshot

- M  .env.local.example
-  M .github/workflows/test.yml
-  M README.md
- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- MM components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/MetadataBar.tsx
-  M components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M  components/FullScreenEditor/__tests__/MetadataBar.test.tsx
-  M components/ImageTray/ImageTray.tsx
-  M components/ImageTray/__tests__/ImageTray.test.tsx
-  M components/TiptapEditor/TiptapEditor.tsx
-  M components/TiptapEditor/__tests__/TiptapEditor.test.tsx
- M  convex/posts.ts
- M  convex/schema.ts
- M  lib/__tests__/github.test.ts
- A  lib/__tests__/imageAlt.test.ts
- M  lib/__tests__/imageOptimize.test.ts
- M  lib/github.ts
- A  lib/imageAlt.ts
- M  lib/imageOptimize.ts
-  M package-lock.json
-  M scripts/update-docs.mjs
- ?? scripts/__tests__/

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 11:27:27 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	lib/__tests__/github.test.ts
- M	lib/__tests__/imageAlt.test.ts
- M	lib/github.ts
- M	lib/imageAlt.ts

### Working Tree Snapshot

-  M .github/workflows/test.yml
-  M README.md
-  M components/FullScreenEditor/FullScreenEditor.tsx
-  M components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
-  M components/ImageTray/ImageTray.tsx
-  M components/ImageTray/__tests__/ImageTray.test.tsx
-  M components/TiptapEditor/TiptapEditor.tsx
-  M components/TiptapEditor/__tests__/TiptapEditor.test.tsx
- M  lib/__tests__/github.test.ts
- M  lib/__tests__/imageAlt.test.ts
- M  lib/github.ts
- M  lib/imageAlt.ts
-  M package-lock.json
-  M scripts/update-docs.mjs
- ?? scripts/__tests__/

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 11:27:43 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- M	components/TiptapEditor/TiptapEditor.tsx
- M	components/TiptapEditor/__tests__/TiptapEditor.test.tsx

### Working Tree Snapshot

-  M .github/workflows/test.yml
-  M README.md
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
-  M components/ImageTray/ImageTray.tsx
-  M components/ImageTray/__tests__/ImageTray.test.tsx
- M  components/TiptapEditor/TiptapEditor.tsx
- M  components/TiptapEditor/__tests__/TiptapEditor.test.tsx
-  M package-lock.json
-  M scripts/update-docs.mjs
- ?? scripts/__tests__/

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 11:39:34 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	.github/workflows/test.yml
- M	README.md

### Working Tree Snapshot

- M  .github/workflows/test.yml
- M  README.md
-  M components/ImageTray/ImageTray.tsx
-  M components/ImageTray/__tests__/ImageTray.test.tsx
-  M package-lock.json
-  M scripts/update-docs.mjs
- ?? scripts/__tests__/

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 11:39:43 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	components/ImageTray/ImageTray.tsx
- M	components/ImageTray/__tests__/ImageTray.test.tsx

### Working Tree Snapshot

- M  components/ImageTray/ImageTray.tsx
- M  components/ImageTray/__tests__/ImageTray.test.tsx
-  M package-lock.json
-  M scripts/update-docs.mjs
- ?? scripts/__tests__/

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 11:40:10 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- A	scripts/__tests__/update-docs.test.ts
- M	scripts/update-docs.mjs

### Working Tree Snapshot

-  M package-lock.json
- A  scripts/__tests__/update-docs.test.ts
- M  scripts/update-docs.mjs

### Branch

- resonate/zai-alt-text-blog-publish

## 04/20/2026 16:27:46 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	lib/__tests__/github.test.ts
- M	lib/github.ts

### Working Tree Snapshot

- M  lib/__tests__/github.test.ts
- M  lib/github.ts

### Branch

- feature/fullscreen-editor

## 06/05/2026 01:09:21 PDT

### Summary

- Touched the captured ideas experience.
- Touched auth or environment wiring.
- Touched the main dashboard surfaces.

### Staged Changes

- M	.env.local.example
- M	app/api/publish/route.ts
- A	app/api/v2/generate-draft/route.ts
- A	app/api/v2/validate-youtube/route.ts
- M	app/ideas/page.tsx
- M	app/layout.tsx
- M	app/page.tsx
- A	app/v2/page.tsx
- M	components/ConvexClientProvider.tsx
- A	components/V2ResonateApp.tsx
- A	lib/__tests__/v2.test.ts
- M	lib/github.ts
- A	lib/v2.ts

### Working Tree Snapshot

- M  .env.local.example
- M  app/api/publish/route.ts
- A  app/api/v2/generate-draft/route.ts
- A  app/api/v2/validate-youtube/route.ts
- M  app/ideas/page.tsx
- M  app/layout.tsx
- M  app/page.tsx
- A  app/v2/page.tsx
- M  components/ConvexClientProvider.tsx
- A  components/V2ResonateApp.tsx
- A  lib/__tests__/v2.test.ts
- M  lib/github.ts
- A  lib/v2.ts
-  M package-lock.json

### Branch

- codex/postiz-v2-mvp

## 06/05/2026 01:13:48 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/api/v2/generate-draft/__tests__/route.test.ts

### Working Tree Snapshot

- A  app/api/v2/generate-draft/__tests__/route.test.ts
-  M package-lock.json

### Branch

- codex/postiz-v2-mvp

## 06/05/2026 01:16:39 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	lib/__tests__/github.test.ts

### Working Tree Snapshot

- M  lib/__tests__/github.test.ts
-  M package-lock.json

### Branch

- codex/postiz-v2-mvp

## 06/05/2026 01:32:03 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/api/v2/ops/validate-workflow/__tests__/route.test.ts
- A	app/api/v2/ops/validate-workflow/route.ts
- M	proxy.ts

### Working Tree Snapshot

- A  app/api/v2/ops/validate-workflow/__tests__/route.test.ts
- A  app/api/v2/ops/validate-workflow/route.ts
- M  proxy.ts

### Branch

- codex/prod-v2-workflow-validation

## 06/05/2026 02:14:05 PDT

### Summary

- Added the Postiz feasibility spike report for issue #39.
- Recorded successful Postiz dependency installation under Node 22.
- Documented that Docker or a hosted container runtime is still required for vanilla app runtime proof.

### Staged Changes

- A	docs/plans/2026-06-05-postiz-feasibility-spike.md
- M	docs/changelog.md
- M	docs/project-status.md

### Working Tree Snapshot

- A  docs/plans/2026-06-05-postiz-feasibility-spike.md
- M  docs/changelog.md
- M  docs/project-status.md

### Branch

- codex/postiz-feasibility-report

## 06/05/2026 02:36:30 PDT

### Summary

- Completed local vanilla Postiz runtime validation for issue #39 with Colima/QEMU and Docker Compose.
- Verified the Postiz register page, backend health via `can-register`, Temporal startup, local account creation, auth cookie issuance, authenticated redirect, and persisted Corvo Labs placeholder organization.
- Documented the VZ bind-mount failure and the QEMU/external-volume workaround used for this local proof.

### Staged Changes

- M	docs/changelog.md
- M	docs/plans/2026-06-05-postiz-feasibility-spike.md
- M	docs/project-status.md

### Working Tree Snapshot

- M  docs/changelog.md
- M  docs/plans/2026-06-05-postiz-feasibility-spike.md
- M  docs/project-status.md

### Branch

- codex/postiz-feasibility-report

## 06/05/2026 02:45:00 PDT

### Summary

- Added the Postiz rebuild foundation runbook for issue #40.
- Chose a sibling customized Postiz fork/service strategy while keeping this repository as the transition control plane and legacy Resonate app.
- Documented local runtime commands, side-by-side `/v2` deployment routing, environment/secret requirements, upstream sync workflow, customization boundaries, and smoke-test checklist.

### Staged Changes

- A	docs/plans/2026-06-05-postiz-foundation-runbook.md
- M	docs/changelog.md
- M	docs/project-status.md

### Working Tree Snapshot

- A  docs/plans/2026-06-05-postiz-foundation-runbook.md
- M  docs/changelog.md
- M  docs/project-status.md

### Branch

- codex/postiz-foundation-runbook

## 06/05/2026 02:49:00 PDT

### Summary

- Added #41 brand workspace validation notes.
- Created separate local Postiz organizations for Personal, Corvo Labs, the lower dB, and FreshProof through the normal registration API.
- Documented that connected-channel validation remains blocked by placeholder/missing provider credentials, with YouTube recommended as the first real unblocker.

### Staged Changes

- A	docs/plans/2026-06-05-postiz-brand-workspace-validation.md
- M	docs/changelog.md
- M	docs/project-status.md

### Working Tree Snapshot

- A  docs/plans/2026-06-05-postiz-brand-workspace-validation.md
- M  docs/changelog.md
- M  docs/project-status.md

### Branch

- codex/postiz-brand-workspace-validation

## 06/05/2026 02:54:00 PDT

### Summary

- Created the actual custom Postiz fork at `jakebutler/resonate-postiz`.
- Rewired `/Volumes/rexy/GitHub/postiz-app` so `origin` points to the custom fork and `upstream` points to `gitroomhq/postiz-app`.
- Updated the foundation runbook and project status with the concrete fork URL and remote strategy.

### Staged Changes

- M	docs/changelog.md
- M	docs/plans/2026-06-05-postiz-foundation-runbook.md
- M	docs/project-status.md

### Working Tree Snapshot

- M  docs/changelog.md
- M  docs/plans/2026-06-05-postiz-foundation-runbook.md
- M  docs/project-status.md

### Branch

- codex/postiz-fork-created

## 06/05/2026 08:39:11 PDT

### Summary

- Adjusted commit-time automation for documentation refreshes.

### Staged Changes

- M	scripts/install-git-hooks.sh

### Working Tree Snapshot

- M  scripts/install-git-hooks.sh

### Branch

- main

## 06/05/2026 13:08:33 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	app/api/v2/generate-draft/__tests__/route.test.ts
- M	app/api/v2/generate-draft/route.ts
- M	components/V2ResonateApp.tsx
- M	lib/__tests__/v2.test.ts
- M	lib/v2.ts

### Working Tree Snapshot

- M  app/api/v2/generate-draft/__tests__/route.test.ts
- M  app/api/v2/generate-draft/route.ts
- M  components/V2ResonateApp.tsx
- M  lib/__tests__/v2.test.ts
- M  lib/v2.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/49-multi-platform-variants

## 06/05/2026 13:22:05 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/V2ResonateApp.tsx
- A	docs/plans/2026-06-05-inbox-draft-management-validation.md
- M	lib/__tests__/v2.test.ts
- M	lib/v2.ts

### Working Tree Snapshot

- M  components/V2ResonateApp.tsx
- A  docs/plans/2026-06-05-inbox-draft-management-validation.md
- M  lib/__tests__/v2.test.ts
- M  lib/v2.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/51-inbox-draft-validation

## 06/05/2026 13:57:49 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	app/api/v2/research-brief/__tests__/route.test.ts
- A	app/api/v2/research-brief/route.ts
- M	components/V2ResonateApp.tsx
- A	docs/plans/2026-06-05-research-editorial-pipeline-spike.md
- A	lib/__tests__/v2Research.test.ts
- M	lib/v2.ts

### Working Tree Snapshot

- A  app/api/v2/research-brief/__tests__/route.test.ts
- A  app/api/v2/research-brief/route.ts
- M  components/V2ResonateApp.tsx
- A  docs/plans/2026-06-05-research-editorial-pipeline-spike.md
- A  lib/__tests__/v2Research.test.ts
- M  lib/v2.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/52-research-editorial-spike

## 06/05/2026 14:13:16 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	app/api/v2/claim-map/__tests__/route.test.ts
- A	app/api/v2/claim-map/route.ts
- M	components/V2ResonateApp.tsx
- A	lib/__tests__/v2ClaimMap.test.ts
- M	lib/v2.ts

### Working Tree Snapshot

- A  app/api/v2/claim-map/__tests__/route.test.ts
- A  app/api/v2/claim-map/route.ts
- M  components/V2ResonateApp.tsx
- A  lib/__tests__/v2ClaimMap.test.ts
- M  lib/v2.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/53-claim-map

## 06/05/2026 14:20:10 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	app/api/v2/editorial-outline/__tests__/route.test.ts
- A	app/api/v2/editorial-outline/route.ts
- A	app/api/v2/long-form-draft/__tests__/route.test.ts
- A	app/api/v2/long-form-draft/route.ts
- M	components/V2ResonateApp.tsx
- A	lib/__tests__/v2Outline.test.ts
- M	lib/v2.ts

### Working Tree Snapshot

- A  app/api/v2/editorial-outline/__tests__/route.test.ts
- A  app/api/v2/editorial-outline/route.ts
- A  app/api/v2/long-form-draft/__tests__/route.test.ts
- A  app/api/v2/long-form-draft/route.ts
- M  components/V2ResonateApp.tsx
- A  lib/__tests__/v2Outline.test.ts
- M  lib/v2.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/54-outline-draft

## 06/05/2026 14:22:36 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/cutover-checklist.md
- A	docs/ops-runbook.md

### Working Tree Snapshot

- A  docs/cutover-checklist.md
- A  docs/ops-runbook.md
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/55-cutover-checklist

## 06/05/2026 14:25:10 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	app/api/v2/__tests__/e2e-mvp-flow.test.ts

### Working Tree Snapshot

- A  app/api/v2/__tests__/e2e-mvp-flow.test.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- feat/56-e2e-hardening

## 06/05/2026 16:18:29 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched the captured ideas experience.

### Staged Changes

- M	app/api/v2/claim-map/route.ts
- M	app/api/v2/editorial-outline/__tests__/route.test.ts
- M	app/api/v2/editorial-outline/route.ts
- M	app/api/v2/research-brief/route.ts
- M	app/ideas/__tests__/page.test.tsx
- M	components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- M	components/IdeasPage/__tests__/IdeasPage.test.tsx
- M	components/SetupPage/__tests__/SetupPage.test.tsx
- M	components/V2ResonateApp.tsx
- A	components/__tests__/V2ResonateApp.test.tsx
- M	lib/__tests__/v2Research.test.ts
- M	vitest.config.ts

### Working Tree Snapshot

- M  app/api/v2/claim-map/route.ts
- M  app/api/v2/editorial-outline/__tests__/route.test.ts
- M  app/api/v2/editorial-outline/route.ts
- M  app/api/v2/research-brief/route.ts
- M  app/ideas/__tests__/page.test.tsx
- M  components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- M  components/IdeasPage/__tests__/IdeasPage.test.tsx
- M  components/SetupPage/__tests__/SetupPage.test.tsx
- M  components/V2ResonateApp.tsx
- A  components/__tests__/V2ResonateApp.test.tsx
- M  lib/__tests__/v2Research.test.ts
- M  vitest.config.ts
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- codex/fix-v2-validation-gates

## 06/05/2026 17:53:10 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	app/api/v2/editorial-outline/__tests__/route.test.ts
- M	app/api/v2/editorial-outline/route.ts
- M	app/api/v2/research-brief/__tests__/route.test.ts
- M	app/api/v2/research-brief/route.ts
- M	components/V2ResonateApp.tsx
- M	components/__tests__/V2ResonateApp.test.tsx
- M	docs/cutover-checklist.md
- M	docs/ops-runbook.md
- M	docs/plans/2026-06-05-research-editorial-pipeline-spike.md

### Working Tree Snapshot

- M  app/api/v2/editorial-outline/__tests__/route.test.ts
- M  app/api/v2/editorial-outline/route.ts
- M  app/api/v2/research-brief/__tests__/route.test.ts
- M  app/api/v2/research-brief/route.ts
- M  components/V2ResonateApp.tsx
- M  components/__tests__/V2ResonateApp.test.tsx
- M  docs/cutover-checklist.md
- M  docs/ops-runbook.md
- M  docs/plans/2026-06-05-research-editorial-pipeline-spike.md
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- codex/fix-v2-outline-and-source-review

## 06/05/2026 18:14:37 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	app/api/v2/editorial-outline/__tests__/route.test.ts
- M	app/api/v2/editorial-outline/route.ts
- M	components/V2ResonateApp.tsx
- M	components/__tests__/V2ResonateApp.test.tsx

### Working Tree Snapshot

- M  app/api/v2/editorial-outline/__tests__/route.test.ts
- M  app/api/v2/editorial-outline/route.ts
- M  components/V2ResonateApp.tsx
- M  components/__tests__/V2ResonateApp.test.tsx
- ?? CONTEXT.md
- ?? docs/adr/

### Branch

- codex/fix-v2-citation-plan-object

## 06/06/2026 02:05:11 PDT

### Summary

- Updated repository documentation and handoff records.
- Adjusted commit-time automation for documentation refreshes.
- Touched the workflow board or editorial workflow logic.
- Touched the captured ideas experience.
- Touched AI assistant request or prompt plumbing.
- Touched auth or environment wiring.
- Touched the main dashboard surfaces.

### Staged Changes

- A	.codex/prompts/documentation-subagent.md
- M	.env.local.example
- A	.githooks/pre-commit
- A	.githooks/pre-commit.local.example
- A	.github/workflows/test.yml
- M	.gitignore
- M	README.md
- A	app/__tests__/page.test.tsx
- A	app/api/llm/__tests__/route.test.ts
- A	app/api/llm/route.ts
- A	app/api/publish/__tests__/route.test.ts
- A	app/api/publish/route.ts
- A	app/api/v2/__tests__/e2e-mvp-flow.test.ts
- A	app/api/v2/claim-map/__tests__/route.test.ts
- A	app/api/v2/claim-map/route.ts
- A	app/api/v2/editorial-outline/__tests__/route.test.ts
- A	app/api/v2/editorial-outline/route.ts
- A	app/api/v2/generate-draft/__tests__/route.test.ts
- A	app/api/v2/generate-draft/route.ts
- A	app/api/v2/long-form-draft/__tests__/route.test.ts
- A	app/api/v2/long-form-draft/route.ts
- A	app/api/v2/ops/validate-workflow/__tests__/route.test.ts
- A	app/api/v2/ops/validate-workflow/route.ts
- A	app/api/v2/research-brief/__tests__/route.test.ts
- A	app/api/v2/research-brief/route.ts
- A	app/api/v2/validate-youtube/route.ts
- A	app/editor/[id]/page.tsx
- A	app/favicon.ico
- A	app/globals.css
- A	app/icon.svg
- A	app/ideas/__tests__/page.test.tsx
- A	app/ideas/page.tsx
- A	app/layout.tsx
- A	app/page.tsx
- A	app/setup/page.tsx
- A	app/sign-in/[[...sign-in]]/page.tsx
- A	app/sign-up/[[...sign-up]]/page.tsx
- A	app/v2/page.tsx
- A	components.json
- A	components/AIAssistant/AIAssistant.tsx
- A	components/AIAssistant/__tests__/AIAssistant.test.tsx
- A	components/BlogPostEditor/BlogPostEditor.tsx
- A	components/BlogPostEditor/__tests__/BlogPostEditor.test.tsx
- A	components/Calendar/Calendar.tsx
- A	components/Calendar/__tests__/Calendar.test.tsx
- A	components/ContentLibrary/ContentLibrary.tsx
- A	components/ContentLibrary/__tests__/ContentLibrary.test.tsx
- A	components/ConvexClientProvider.tsx
- A	components/CreatePostModal/CreatePostModal.tsx
- A	components/CreatePostModal/__tests__/CreatePostModal.test.tsx
- A	components/EditorChat/EditorChat.tsx
- A	components/EditorChat/__tests__/EditorChat.test.tsx
- A	components/FullScreenEditor/FullScreenEditor.tsx
- A	components/FullScreenEditor/MetadataBar.tsx
- A	components/FullScreenEditor/ResizeHandle.tsx
- A	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A	components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- A	components/IdeaDetail/IdeaDetail.tsx
- A	components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- A	components/IdeasPage/IdeasPage.tsx
- A	components/IdeasPage/__tests__/IdeasPage.test.tsx
- A	components/ImageTray/ImageTray.tsx
- A	components/ImageTray/__tests__/ImageTray.test.tsx
- A	components/LinkedInPostEditor/LinkedInPostEditor.tsx
- A	components/LinkedInPostEditor/__tests__/LinkedInPostEditor.test.tsx
- A	components/PersistedPublishingPanel.tsx
- A	components/SetupPage/SetupPage.tsx
- A	components/SetupPage/__tests__/SetupPage.test.tsx
- A	components/TiptapEditor/TiptapEditor.tsx
- A	components/TiptapEditor/Toolbar.tsx
- A	components/TiptapEditor/__tests__/TiptapEditor.test.tsx
- A	components/TiptapEditor/__tests__/Toolbar.test.tsx
- A	components/V2ResonateApp.tsx
- A	components/WorkflowBoard/WorkflowBoard.tsx
- A	components/WorkflowBoard/WorkflowDraftEditor.tsx
- A	components/WorkflowBoard/WorkflowIdeaModal.tsx
- A	components/WorkflowBoard/__tests__/WorkflowBoard.test.tsx
- A	components/WorkflowBoard/__tests__/WorkflowDraftEditor.test.tsx
- A	components/WorkflowBoard/__tests__/WorkflowIdeaModal.test.tsx
- A	components/__tests__/ConvexClientProvider.test.tsx
- A	components/__tests__/IdeasPage.test.tsx
- A	components/__tests__/PersistedPublishingPanel.test.tsx
- A	components/__tests__/V2ResonateApp.test.tsx
- A	components/kibo-ui/choicebox/index.tsx
- A	components/kibo-ui/combobox/index.tsx
- A	components/kibo-ui/kanban/index.tsx
- A	components/ui/Modal.tsx
- A	components/ui/SlideOver.tsx
- A	components/ui/Toggle.tsx
- A	components/ui/__tests__/Button.test.tsx
- A	components/ui/__tests__/FieldAndInputGroup.test.tsx
- A	components/ui/__tests__/Modal.test.tsx
- A	components/ui/__tests__/Primitives.test.tsx
- A	components/ui/__tests__/SlideOver.test.tsx
- A	components/ui/__tests__/Toggle.test.tsx
- A	components/ui/badge.tsx
- A	components/ui/button.tsx
- A	components/ui/card.tsx
- A	components/ui/command.tsx
- A	components/ui/dialog.tsx
- A	components/ui/drawer.tsx
- A	components/ui/dropdown-menu.tsx
- A	components/ui/field.tsx
- A	components/ui/input-group.tsx
- A	components/ui/input.tsx
- A	components/ui/label.tsx
- A	components/ui/popover.tsx
- A	components/ui/radio-group.tsx
- A	components/ui/scroll-area.tsx
- A	components/ui/select.tsx
- A	components/ui/separator.tsx
- A	components/ui/sheet.tsx
- A	components/ui/switch.tsx
- A	components/ui/tabs.tsx
- A	components/ui/textarea.tsx
- A	convex/__tests__/ideasApi.test.ts
- A	convex/_generated/api.d.ts
- A	convex/_generated/api.js
- A	convex/_generated/dataModel.d.ts
- A	convex/_generated/server.d.ts
- A	convex/_generated/server.js
- A	convex/auth.config.ts
- A	convex/backfill.ts
- A	convex/ideas.ts
- A	convex/posts.ts
- A	convex/schema.ts
- A	convex/settings.ts
- A	convex/v2Publishing.ts
- A	convex/v2Research.ts
- A	convex/workflow.ts
- A	docs/adr/0001-postiz-spine.md
- A	docs/adr/0002-provider-routing-and-approval.md
- A	docs/adr/0003-deployment-runtime.md
- A	docs/changelog.md
- A	docs/cutover-checklist.md
- A	docs/glossary.md
- A	docs/live-provider-validation.md
- A	docs/migration-dry-run.md
- A	docs/mvp-implementation-map.md
- A	docs/ops-runbook.md
- A	docs/plans/2026-03-05-ai-assistant-code-review-fixes.md
- A	docs/plans/2026-03-07-inspiration-ideas-design.md
- A	docs/plans/2026-03-07-inspiration-ideas-implementation.md
- A	docs/plans/2026-03-10-content-backfill.md
- A	docs/plans/2026-03-11-kibo-workflow-migration.md
- A	docs/plans/2026-04-09-fullscreen-editor-implementation-plan.md
- A	docs/plans/2026-04-09-ppg-flow-implementation-plan.md
- A	docs/plans/2026-06-05-inbox-draft-management-validation.md
- A	docs/plans/2026-06-05-postiz-brand-workspace-validation.md
- A	docs/plans/2026-06-05-postiz-feasibility-spike.md
- A	docs/plans/2026-06-05-postiz-foundation-runbook.md
- A	docs/plans/2026-06-05-research-editorial-pipeline-spike.md
- A	docs/project-status.md
- A	docs/spec.md
- A	e2e/dashboard.spec.ts
- A	e2e/setup-flow.spec.ts
- A	eslint.config.mjs
- A	lib/__tests__/backfill.test.ts
- A	lib/__tests__/cortex.test.ts
- A	lib/__tests__/github.test.ts
- A	lib/__tests__/ideas.test.ts
- A	lib/__tests__/imageAlt.test.ts
- A	lib/__tests__/imageOptimize.test.ts
- A	lib/__tests__/llmClient.test.ts
- A	lib/__tests__/v2.test.ts
- A	lib/__tests__/v2ClaimMap.test.ts
- A	lib/__tests__/v2Migration.test.ts
- A	lib/__tests__/v2Outline.test.ts
- A	lib/__tests__/v2ProviderAdapters.test.ts
- A	lib/__tests__/v2Research.test.ts
- A	lib/__tests__/workflow.test.ts
- A	lib/__tests__/workflowBoard.test.ts
- A	lib/backfill.ts
- A	lib/cortex.ts
- A	lib/github.ts
- A	lib/ideas.ts
- A	lib/imageAlt.ts
- A	lib/imageOptimize.ts
- A	lib/llmClient.ts
- A	lib/models.ts
- A	lib/utils.ts
- A	lib/v2.ts
- A	lib/v2Migration.ts
- A	lib/v2ProviderAdapters.ts
- A	lib/workflow.ts
- A	lib/workflowBoard.ts
- A	next.config.ts
- A	package-lock.json
- A	package.json
- A	playwright.config.ts
- A	postcss.config.mjs
- A	proxy.ts
- A	public/file.svg
- A	public/globe.svg
- A	public/next.svg
- A	public/vercel.svg
- A	public/window.svg
- A	scripts/__tests__/update-docs.test.ts
- A	scripts/backfill-content.ts
- A	scripts/install-git-hooks.sh
- A	scripts/linkedin-backfill.json
- A	scripts/update-docs.mjs
- A	scripts/v2-migration-dry-run.mjs
- A	tests/fixtures/resonate-v1-export.sample.json
- A	tests/setup.ts
- A	tsconfig.json
- A	tsconfig.typecheck.json
- A	vitest.config.ts

### Working Tree Snapshot

- A  .codex/prompts/documentation-subagent.md
- M  .env.local.example
- A  .githooks/pre-commit
- A  .githooks/pre-commit.local.example
- A  .github/workflows/test.yml
- M  .gitignore
- M  README.md
- A  app/__tests__/page.test.tsx
- A  app/api/llm/__tests__/route.test.ts
- A  app/api/llm/route.ts
- A  app/api/publish/__tests__/route.test.ts
- A  app/api/publish/route.ts
- A  app/api/v2/__tests__/e2e-mvp-flow.test.ts
- A  app/api/v2/claim-map/__tests__/route.test.ts
- A  app/api/v2/claim-map/route.ts
- A  app/api/v2/editorial-outline/__tests__/route.test.ts
- A  app/api/v2/editorial-outline/route.ts
- A  app/api/v2/generate-draft/__tests__/route.test.ts
- A  app/api/v2/generate-draft/route.ts
- A  app/api/v2/long-form-draft/__tests__/route.test.ts
- A  app/api/v2/long-form-draft/route.ts
- A  app/api/v2/ops/validate-workflow/__tests__/route.test.ts
- A  app/api/v2/ops/validate-workflow/route.ts
- A  app/api/v2/research-brief/__tests__/route.test.ts
- A  app/api/v2/research-brief/route.ts
- A  app/api/v2/validate-youtube/route.ts
- A  app/editor/[id]/page.tsx
- A  app/favicon.ico
- A  app/globals.css
- A  app/icon.svg
- A  app/ideas/__tests__/page.test.tsx
- A  app/ideas/page.tsx
- A  app/layout.tsx
- A  app/page.tsx
- A  app/setup/page.tsx
- A  app/sign-in/[[...sign-in]]/page.tsx
- A  app/sign-up/[[...sign-up]]/page.tsx
- A  app/v2/page.tsx
- A  components.json
- A  components/AIAssistant/AIAssistant.tsx
- A  components/AIAssistant/__tests__/AIAssistant.test.tsx
- A  components/BlogPostEditor/BlogPostEditor.tsx
- A  components/BlogPostEditor/__tests__/BlogPostEditor.test.tsx
- A  components/Calendar/Calendar.tsx
- A  components/Calendar/__tests__/Calendar.test.tsx
- A  components/ContentLibrary/ContentLibrary.tsx
- A  components/ContentLibrary/__tests__/ContentLibrary.test.tsx
- A  components/ConvexClientProvider.tsx
- A  components/CreatePostModal/CreatePostModal.tsx
- A  components/CreatePostModal/__tests__/CreatePostModal.test.tsx
- A  components/EditorChat/EditorChat.tsx
- A  components/EditorChat/__tests__/EditorChat.test.tsx
- A  components/FullScreenEditor/FullScreenEditor.tsx
- A  components/FullScreenEditor/MetadataBar.tsx
- A  components/FullScreenEditor/ResizeHandle.tsx
- A  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A  components/FullScreenEditor/__tests__/MetadataBar.test.tsx
- A  components/IdeaDetail/IdeaDetail.tsx
- A  components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- A  components/IdeasPage/IdeasPage.tsx
- A  components/IdeasPage/__tests__/IdeasPage.test.tsx
- A  components/ImageTray/ImageTray.tsx
- A  components/ImageTray/__tests__/ImageTray.test.tsx
- A  components/LinkedInPostEditor/LinkedInPostEditor.tsx
- A  components/LinkedInPostEditor/__tests__/LinkedInPostEditor.test.tsx
- A  components/PersistedPublishingPanel.tsx
- A  components/SetupPage/SetupPage.tsx
- A  components/SetupPage/__tests__/SetupPage.test.tsx
- A  components/TiptapEditor/TiptapEditor.tsx
- A  components/TiptapEditor/Toolbar.tsx
- A  components/TiptapEditor/__tests__/TiptapEditor.test.tsx
- A  components/TiptapEditor/__tests__/Toolbar.test.tsx
- A  components/V2ResonateApp.tsx
- A  components/WorkflowBoard/WorkflowBoard.tsx
- A  components/WorkflowBoard/WorkflowDraftEditor.tsx
- A  components/WorkflowBoard/WorkflowIdeaModal.tsx
- A  components/WorkflowBoard/__tests__/WorkflowBoard.test.tsx
- A  components/WorkflowBoard/__tests__/WorkflowDraftEditor.test.tsx
- A  components/WorkflowBoard/__tests__/WorkflowIdeaModal.test.tsx
- A  components/__tests__/ConvexClientProvider.test.tsx
- A  components/__tests__/IdeasPage.test.tsx
- A  components/__tests__/PersistedPublishingPanel.test.tsx
- A  components/__tests__/V2ResonateApp.test.tsx
- A  components/kibo-ui/choicebox/index.tsx
- A  components/kibo-ui/combobox/index.tsx
- A  components/kibo-ui/kanban/index.tsx
- A  components/ui/Modal.tsx
- A  components/ui/SlideOver.tsx
- A  components/ui/Toggle.tsx
- A  components/ui/__tests__/Button.test.tsx
- A  components/ui/__tests__/FieldAndInputGroup.test.tsx
- A  components/ui/__tests__/Modal.test.tsx
- A  components/ui/__tests__/Primitives.test.tsx
- A  components/ui/__tests__/SlideOver.test.tsx
- A  components/ui/__tests__/Toggle.test.tsx
- A  components/ui/badge.tsx
- A  components/ui/button.tsx
- A  components/ui/card.tsx
- A  components/ui/command.tsx
- A  components/ui/dialog.tsx
- A  components/ui/drawer.tsx
- A  components/ui/dropdown-menu.tsx
- A  components/ui/field.tsx
- A  components/ui/input-group.tsx
- A  components/ui/input.tsx
- A  components/ui/label.tsx
- A  components/ui/popover.tsx
- A  components/ui/radio-group.tsx
- A  components/ui/scroll-area.tsx
- A  components/ui/select.tsx
- A  components/ui/separator.tsx
- A  components/ui/sheet.tsx
- A  components/ui/switch.tsx
- A  components/ui/tabs.tsx
- A  components/ui/textarea.tsx
- A  convex/__tests__/ideasApi.test.ts
- A  convex/_generated/api.d.ts
- A  convex/_generated/api.js
- A  convex/_generated/dataModel.d.ts
- A  convex/_generated/server.d.ts
- A  convex/_generated/server.js
- A  convex/auth.config.ts
- A  convex/backfill.ts
- A  convex/ideas.ts
- A  convex/posts.ts
- A  convex/schema.ts
- A  convex/settings.ts
- A  convex/v2Publishing.ts
- A  convex/v2Research.ts
- A  convex/workflow.ts
- A  docs/adr/0001-postiz-spine.md
- A  docs/adr/0002-provider-routing-and-approval.md
- A  docs/adr/0003-deployment-runtime.md
- A  docs/changelog.md
- A  docs/cutover-checklist.md
- A  docs/glossary.md
- A  docs/live-provider-validation.md
- A  docs/migration-dry-run.md
- A  docs/mvp-implementation-map.md
- A  docs/ops-runbook.md
- A  docs/plans/2026-03-05-ai-assistant-code-review-fixes.md
- A  docs/plans/2026-03-07-inspiration-ideas-design.md
- A  docs/plans/2026-03-07-inspiration-ideas-implementation.md
- A  docs/plans/2026-03-10-content-backfill.md
- A  docs/plans/2026-03-11-kibo-workflow-migration.md
- A  docs/plans/2026-04-09-fullscreen-editor-implementation-plan.md
- A  docs/plans/2026-04-09-ppg-flow-implementation-plan.md
- A  docs/plans/2026-06-05-inbox-draft-management-validation.md
- A  docs/plans/2026-06-05-postiz-brand-workspace-validation.md
- A  docs/plans/2026-06-05-postiz-feasibility-spike.md
- A  docs/plans/2026-06-05-postiz-foundation-runbook.md
- A  docs/plans/2026-06-05-research-editorial-pipeline-spike.md
- A  docs/project-status.md
- A  docs/spec.md
- A  e2e/dashboard.spec.ts
- A  e2e/setup-flow.spec.ts
- A  eslint.config.mjs
- A  lib/__tests__/backfill.test.ts
- A  lib/__tests__/cortex.test.ts
- A  lib/__tests__/github.test.ts
- A  lib/__tests__/ideas.test.ts
- A  lib/__tests__/imageAlt.test.ts
- A  lib/__tests__/imageOptimize.test.ts
- A  lib/__tests__/llmClient.test.ts
- A  lib/__tests__/v2.test.ts
- A  lib/__tests__/v2ClaimMap.test.ts
- A  lib/__tests__/v2Migration.test.ts
- A  lib/__tests__/v2Outline.test.ts
- A  lib/__tests__/v2ProviderAdapters.test.ts
- A  lib/__tests__/v2Research.test.ts
- A  lib/__tests__/workflow.test.ts
- A  lib/__tests__/workflowBoard.test.ts
- A  lib/backfill.ts
- A  lib/cortex.ts
- A  lib/github.ts
- A  lib/ideas.ts
- A  lib/imageAlt.ts
- A  lib/imageOptimize.ts
- A  lib/llmClient.ts
- A  lib/models.ts
- A  lib/utils.ts
- A  lib/v2.ts
- A  lib/v2Migration.ts
- A  lib/v2ProviderAdapters.ts
- A  lib/workflow.ts
- A  lib/workflowBoard.ts
- A  next.config.ts
- A  package-lock.json
- A  package.json
- A  playwright.config.ts
- A  postcss.config.mjs
- A  proxy.ts
- A  public/file.svg
- A  public/globe.svg
- A  public/next.svg
- A  public/vercel.svg
- A  public/window.svg
- A  scripts/__tests__/update-docs.test.ts
- A  scripts/backfill-content.ts
- A  scripts/install-git-hooks.sh
- A  scripts/linkedin-backfill.json
- A  scripts/update-docs.mjs
- A  scripts/v2-migration-dry-run.mjs
- A  tests/fixtures/resonate-v1-export.sample.json
- A  tests/setup.ts
- A  tsconfig.json
- A  tsconfig.typecheck.json
- A  vitest.config.ts

### Branch

- codex/resonate-v2-mvp-foundation

## 06/06/2026 02:10:41 PDT

### Summary

- Touched the main dashboard surfaces.

### Staged Changes

- M	.github/workflows/test.yml
- M	app/page.tsx

### Working Tree Snapshot

- M  .github/workflows/test.yml
- M  app/page.tsx

### Branch

- codex/resonate-v2-mvp-foundation

## 06/06/2026 02:11:23 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- No staged changes were present when the docs refresh ran.

### Working Tree Snapshot

- Working tree was clean.

### Branch

- codex/resonate-v2-mvp-foundation

## 06/06/2026 02:26:17 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- No staged changes were present when the docs refresh ran.

### Working Tree Snapshot

-  M docs/mvp-implementation-map.md
-  M docs/ops-runbook.md

### Branch

- codex/resonate-v2-mvp-foundation

## 06/06/2026 10:47:01 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	app/v2/page.tsx
- A	app/v2/research/page.tsx
- M	docs/adr/0002-provider-routing-and-approval.md
- A	docs/adr/0004-single-composer.md
- M	docs/cutover-checklist.md
- M	docs/mvp-implementation-map.md

### Working Tree Snapshot

- M  app/v2/page.tsx
- A  app/v2/research/page.tsx
- M  docs/adr/0002-provider-routing-and-approval.md
- A  docs/adr/0004-single-composer.md
- M  docs/cutover-checklist.md
- M  docs/mvp-implementation-map.md

### Branch

- b1-foundation-cleanups

## 06/06/2026 11:11:01 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	convex/__tests__/ideasApi.test.ts
- M	convex/_generated/api.d.ts
- M	convex/_generated/api.js
- M	convex/_generated/dataModel.d.ts
- M	convex/_generated/server.d.ts
- M	convex/_generated/server.js
- A	convex/githubPrSync.ts
- M	convex/v2Publishing.ts
- M	lib/__tests__/github.test.ts
- M	lib/github.ts

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  convex/__tests__/ideasApi.test.ts
- M  convex/_generated/api.d.ts
- M  convex/_generated/api.js
- M  convex/_generated/dataModel.d.ts
- M  convex/_generated/server.d.ts
- M  convex/_generated/server.js
- A  convex/githubPrSync.ts
- M  convex/v2Publishing.ts
- M  lib/__tests__/github.test.ts
- M  lib/github.ts

### Branch

- b2d-reschedule-pr-policy

## 06/06/2026 11:15:34 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	vitest.config.ts

### Working Tree Snapshot

- M  vitest.config.ts
- ?? scripts/patch-panel.py

### Branch

- b2b-ideas-merge

## 06/06/2026 11:23:04 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.gitignore
- M	docs/migration-dry-run.md
- A	docs/migration-real-export-summary.md
- A	scripts/convert-convex-export-to-v1-json.mjs

### Working Tree Snapshot

- M  .gitignore
- M  docs/migration-dry-run.md
- A  docs/migration-real-export-summary.md
- A  scripts/convert-convex-export-to-v1-json.mjs

### Branch

- b3-real-migration-dry-run

## 06/06/2026 11:47:45 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/cutover-checklist.md
- A	docs/smoke-runs/2026-06-06-cutover-readiness.md
- A	scripts/cutover-smoke.mjs

### Working Tree Snapshot

- M  docs/cutover-checklist.md
- A  docs/smoke-runs/2026-06-06-cutover-readiness.md
-  M lib/__tests__/v2ProviderAdapters.test.ts
- A  scripts/cutover-smoke.mjs
- ?? .github/workflows/zernio-live-validation.yml
- ?? docs/zernio-api-notes.md
- ?? lib/__tests__/providerAdapterContract.ts
- ?? scripts/zernio-live-validation.mjs

### Branch

- b6-cutover-smoke

## 06/06/2026 12:26:41 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/cutover-checklist.md
- M	docs/smoke-runs/2026-06-06-authenticated-smoke.md
- A	docs/smoke-runs/2026-06-06-production-readiness.md

### Working Tree Snapshot

- M  docs/cutover-checklist.md
- M  docs/smoke-runs/2026-06-06-authenticated-smoke.md
- A  docs/smoke-runs/2026-06-06-production-readiness.md

### Branch

- cutover-c3-final-review

## 06/06/2026 23:51:53 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched the captured ideas experience.
- Touched the main dashboard surfaces.

### Staged Changes

- M	app/__tests__/page.test.tsx
- R081	app/api/v2/__tests__/e2e-mvp-flow.test.ts	app/api/__tests__/e2e-mvp-flow.test.ts
- A	app/api/blog-pr-status/route.ts
- R095	app/api/v2/claim-map/__tests__/route.test.ts	app/api/claim-map/__tests__/route.test.ts
- R094	app/api/v2/claim-map/route.ts	app/api/claim-map/route.ts
- R097	app/api/v2/editorial-outline/__tests__/route.test.ts	app/api/editorial-outline/__tests__/route.test.ts
- R093	app/api/v2/editorial-outline/route.ts	app/api/editorial-outline/route.ts
- R096	app/api/v2/generate-draft/__tests__/route.test.ts	app/api/generate-draft/__tests__/route.test.ts
- R096	app/api/v2/generate-draft/route.ts	app/api/generate-draft/route.ts
- R095	app/api/v2/long-form-draft/__tests__/route.test.ts	app/api/long-form-draft/__tests__/route.test.ts
- R097	app/api/v2/long-form-draft/route.ts	app/api/long-form-draft/route.ts
- R093	app/api/v2/ops/validate-workflow/__tests__/route.test.ts	app/api/ops/validate-workflow/__tests__/route.test.ts
- R095	app/api/v2/ops/validate-workflow/route.ts	app/api/ops/validate-workflow/route.ts
- A	app/api/providers/validate/route.ts
- R097	app/api/v2/research-brief/__tests__/route.test.ts	app/api/research-brief/__tests__/route.test.ts
- R094	app/api/v2/research-brief/route.ts	app/api/research-brief/route.ts
- R100	app/api/v2/validate-youtube/route.ts	app/api/validate-youtube/route.ts
- A	app/calendar/page.tsx
- M	app/ideas/page.tsx
- M	app/page.tsx
- A	app/research/page.tsx
- A	app/research/review/[postId]/page.tsx
- D	app/v2/page.tsx
- D	app/v2/research/page.tsx
- M	components/EditorPageRouter.tsx
- M	components/IdeaDetail/IdeaDetail.tsx
- M	components/IdeasPage/IdeasPage.tsx
- M	components/IdeasPage/__tests__/IdeasPage.test.tsx
- M	components/PersistedPublishingPanel.tsx
- A	components/PublishingPanelErrorBoundary.tsx
- A	components/ResearchApp.tsx
- A	components/SocialConnectionsPanel.tsx
- D	components/V2ResonateApp.tsx
- M	components/__tests__/IdeasPage.test.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- R062	components/__tests__/V2ResonateApp.test.tsx	components/__tests__/ResearchApp.test.tsx
- A	components/shell/BrandSelector.tsx
- A	components/shell/FilterGroup.tsx
- A	components/shell/HighlightCard.tsx
- A	components/shell/MainCard.tsx
- A	components/shell/Notice.tsx
- A	components/shell/PageHeader.tsx
- A	components/shell/PanelHeading.tsx
- A	components/shell/SegmentedControl.tsx
- A	components/shell/Shell.tsx
- A	components/shell/SidebarCard.tsx
- A	components/shell/VariantReviewPanel.tsx
- A	components/shell/WorkspaceLayout.tsx
- A	components/shell/tokens.ts
- M	components/ui/button.tsx
- M	convex/__tests__/ideasApi.test.ts
- R052	convex/__tests__/v2Publishing.test.ts	convex/__tests__/publishing.test.ts
- R096	convex/__tests__/spawnV2Posts.test.ts	convex/__tests__/spawnPosts.test.ts
- M	convex/_generated/api.d.ts
- M	convex/_generated/api.js
- M	convex/_generated/dataModel.d.ts
- M	convex/_generated/server.d.ts
- M	convex/_generated/server.js
- M	convex/githubPrSync.ts
- M	convex/ideas.ts
- R071	convex/v2Publishing.ts	convex/publishing.ts
- R100	convex/v2Research.ts	convex/research.ts
- M	convex/schema.ts
- A	convex/v2Migration.ts
- A	docs/adr/0005-convex-system-of-record.md
- M	docs/changelog.md
- M	docs/cutover-checklist.md
- A	docs/eval/reviewable-parity-script.md
- M	docs/glossary.md
- M	docs/project-status.md
- M	docs/smoke-runs/2026-06-06-authenticated-smoke.md
- M	docs/smoke-runs/2026-06-06-production-readiness.md
- A	docs/v1-ideas-import.md
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/README.md
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/_tables/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaEntries/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaEntries/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaPostLinks/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaPostLinks/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaV2PostLinks/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaV2PostLinks/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeas/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeas/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/ideas/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/ideas/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/posts/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/posts/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/settings/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/settings/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2AuditEvents/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2AuditEvents/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2BrandMemberships/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2BrandMemberships/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Brands/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Brands/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Channels/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Channels/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ClaimMaps/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ClaimMaps/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Claims/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Claims/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2EditorialOutlines/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2EditorialOutlines/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2LongFormDrafts/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2LongFormDrafts/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Posts/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Posts/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ProviderStates/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ProviderStates/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishAttempts/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishAttempts/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishingIntents/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishingIntents/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchBriefs/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchBriefs/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchSources/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchSources/generated_schema.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/workflowDrafts/documents.jsonl
- A	docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/workflowDrafts/generated_schema.jsonl
- A	lib/__tests__/calendarDates.test.ts
- R093	lib/__tests__/v2ClaimMap.test.ts	lib/__tests__/claimMap.test.ts
- R086	lib/__tests__/v2.test.ts	lib/__tests__/domain.test.ts
- M	lib/__tests__/helpers/providerAdapterContract.ts
- R093	lib/__tests__/v2Outline.test.ts	lib/__tests__/outline.test.ts
- R099	lib/__tests__/v2ProviderAdapters.test.ts	lib/__tests__/providerAdapters.test.ts
- R093	lib/__tests__/v2Research.test.ts	lib/__tests__/research.test.ts
- A	lib/calendarDates.ts
- R080	lib/v2.ts	lib/domain.ts
- M	lib/github.ts
- A	lib/ideasAdapter.ts
- R093	lib/v2ProviderAdapters.ts	lib/providerAdapters.ts
- M	lib/v2Migration.ts
- M	next.config.ts
- M	proxy.ts
- M	scripts/buffer-live-validation.mjs
- M	scripts/cutover-smoke.mjs
- A	scripts/rename-drop-v2.mjs
- A	scripts/v2-import-ideas.mjs
- M	scripts/zernio-live-validation.mjs

### Working Tree Snapshot

- M  app/__tests__/page.test.tsx
- R  app/api/v2/__tests__/e2e-mvp-flow.test.ts -> app/api/__tests__/e2e-mvp-flow.test.ts
- A  app/api/blog-pr-status/route.ts
- R  app/api/v2/claim-map/__tests__/route.test.ts -> app/api/claim-map/__tests__/route.test.ts
- R  app/api/v2/claim-map/route.ts -> app/api/claim-map/route.ts
- R  app/api/v2/editorial-outline/__tests__/route.test.ts -> app/api/editorial-outline/__tests__/route.test.ts
- R  app/api/v2/editorial-outline/route.ts -> app/api/editorial-outline/route.ts
- R  app/api/v2/generate-draft/__tests__/route.test.ts -> app/api/generate-draft/__tests__/route.test.ts
- R  app/api/v2/generate-draft/route.ts -> app/api/generate-draft/route.ts
- R  app/api/v2/long-form-draft/__tests__/route.test.ts -> app/api/long-form-draft/__tests__/route.test.ts
- R  app/api/v2/long-form-draft/route.ts -> app/api/long-form-draft/route.ts
- R  app/api/v2/ops/validate-workflow/__tests__/route.test.ts -> app/api/ops/validate-workflow/__tests__/route.test.ts
- R  app/api/v2/ops/validate-workflow/route.ts -> app/api/ops/validate-workflow/route.ts
- A  app/api/providers/validate/route.ts
- R  app/api/v2/research-brief/__tests__/route.test.ts -> app/api/research-brief/__tests__/route.test.ts
- R  app/api/v2/research-brief/route.ts -> app/api/research-brief/route.ts
- R  app/api/v2/validate-youtube/route.ts -> app/api/validate-youtube/route.ts
- A  app/calendar/page.tsx
- M  app/ideas/page.tsx
- M  app/page.tsx
- A  app/research/page.tsx
- A  app/research/review/[postId]/page.tsx
- D  app/v2/page.tsx
- D  app/v2/research/page.tsx
- M  components/EditorPageRouter.tsx
- M  components/IdeaDetail/IdeaDetail.tsx
- M  components/IdeasPage/IdeasPage.tsx
- M  components/IdeasPage/__tests__/IdeasPage.test.tsx
- M  components/PersistedPublishingPanel.tsx
- A  components/PublishingPanelErrorBoundary.tsx
- A  components/ResearchApp.tsx
- A  components/SocialConnectionsPanel.tsx
- D  components/V2ResonateApp.tsx
- M  components/__tests__/IdeasPage.test.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- R  components/__tests__/V2ResonateApp.test.tsx -> components/__tests__/ResearchApp.test.tsx
- A  components/shell/BrandSelector.tsx
- A  components/shell/FilterGroup.tsx
- A  components/shell/HighlightCard.tsx
- A  components/shell/MainCard.tsx
- A  components/shell/Notice.tsx
- A  components/shell/PageHeader.tsx
- A  components/shell/PanelHeading.tsx
- A  components/shell/SegmentedControl.tsx
- A  components/shell/Shell.tsx
- A  components/shell/SidebarCard.tsx
- A  components/shell/VariantReviewPanel.tsx
- A  components/shell/WorkspaceLayout.tsx
- A  components/shell/tokens.ts
- M  components/ui/button.tsx
- M  convex/__tests__/ideasApi.test.ts
- R  convex/__tests__/v2Publishing.test.ts -> convex/__tests__/publishing.test.ts
- R  convex/__tests__/spawnV2Posts.test.ts -> convex/__tests__/spawnPosts.test.ts
- M  convex/_generated/api.d.ts
- M  convex/_generated/api.js
- M  convex/_generated/dataModel.d.ts
- M  convex/_generated/server.d.ts
- M  convex/_generated/server.js
- M  convex/githubPrSync.ts
- M  convex/ideas.ts
- R  convex/v2Publishing.ts -> convex/publishing.ts
- R  convex/v2Research.ts -> convex/research.ts
- M  convex/schema.ts
- A  convex/v2Migration.ts
- A  docs/adr/0005-convex-system-of-record.md
- M  docs/changelog.md
- M  docs/cutover-checklist.md
- A  docs/eval/reviewable-parity-script.md
- M  docs/glossary.md
- M  docs/project-status.md
- M  docs/smoke-runs/2026-06-06-authenticated-smoke.md
- M  docs/smoke-runs/2026-06-06-production-readiness.md
- A  docs/v1-ideas-import.md
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/README.md
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/_tables/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaEntries/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaEntries/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaPostLinks/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaPostLinks/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaV2PostLinks/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeaV2PostLinks/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeas/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/capturedIdeas/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/ideas/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/ideas/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/posts/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/posts/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/settings/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/settings/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2AuditEvents/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2AuditEvents/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2BrandMemberships/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2BrandMemberships/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Brands/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Brands/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Channels/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Channels/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ClaimMaps/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ClaimMaps/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Claims/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Claims/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2EditorialOutlines/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2EditorialOutlines/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2LongFormDrafts/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2LongFormDrafts/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Posts/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2Posts/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ProviderStates/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ProviderStates/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishAttempts/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishAttempts/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishingIntents/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2PublishingIntents/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchBriefs/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchBriefs/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchSources/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/v2ResearchSources/generated_schema.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/workflowDrafts/documents.jsonl
- A  docs/v1-legacy-data/snapshot_healthy-platypus-553_1780767659398368636/workflowDrafts/generated_schema.jsonl
- A  lib/__tests__/calendarDates.test.ts
- R  lib/__tests__/v2ClaimMap.test.ts -> lib/__tests__/claimMap.test.ts
- R  lib/__tests__/v2.test.ts -> lib/__tests__/domain.test.ts
- M  lib/__tests__/helpers/providerAdapterContract.ts
- R  lib/__tests__/v2Outline.test.ts -> lib/__tests__/outline.test.ts
- R  lib/__tests__/v2ProviderAdapters.test.ts -> lib/__tests__/providerAdapters.test.ts
- R  lib/__tests__/v2Research.test.ts -> lib/__tests__/research.test.ts
- A  lib/calendarDates.ts
- R  lib/v2.ts -> lib/domain.ts
- M  lib/github.ts
- A  lib/ideasAdapter.ts
- R  lib/v2ProviderAdapters.ts -> lib/providerAdapters.ts
- M  lib/v2Migration.ts
- M  next.config.ts
- M  proxy.ts
- M  scripts/buffer-live-validation.mjs
- M  scripts/cutover-smoke.mjs
- A  scripts/rename-drop-v2.mjs
- A  scripts/v2-import-ideas.mjs
- M  scripts/zernio-live-validation.mjs

### Branch

- main

## 06/06/2026 (cutover)

### Summary

- Moved `resonate.corvolabs.com` to the `resonate-v2` Vercel project.
- Calendar is now `/` (removed `/calendar` route and `/v2` redirects).
- Legacy v1 dashboard preserved at `/legacy`.
- Updated smoke script and parity eval URLs for production paths.

### Changed

- `app/page.tsx` — publishing calendar home
- `app/legacy/page.tsx` — former v1 dashboard
- `next.config.ts` — removed transitional redirects
- Shell/navigation links → `/` and `/research`
- `scripts/cutover-smoke.mjs`, `docs/eval/reviewable-parity-script.md`

### Branch

- main

## 06/07/2026 00:06:49 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched the captured ideas experience.
- Touched the main dashboard surfaces.

### Staged Changes

- M	app/__tests__/page.test.tsx
- D	app/calendar/page.tsx
- M	app/ideas/page.tsx
- A	app/legacy/page.tsx
- M	app/page.tsx
- M	components/EditorPageRouter.tsx
- M	components/ResearchApp.tsx
- M	components/shell/Shell.tsx
- M	components/shell/VariantReviewPanel.tsx
- M	docs/changelog.md
- M	docs/eval/reviewable-parity-script.md
- M	docs/project-status.md
- M	next.config.ts
- M	scripts/cutover-smoke.mjs

### Working Tree Snapshot

- M  app/__tests__/page.test.tsx
- D  app/calendar/page.tsx
- M  app/ideas/page.tsx
- A  app/legacy/page.tsx
- M  app/page.tsx
- M  components/EditorPageRouter.tsx
- M  components/ResearchApp.tsx
- M  components/shell/Shell.tsx
- M  components/shell/VariantReviewPanel.tsx
- M  docs/changelog.md
- M  docs/eval/reviewable-parity-script.md
- M  docs/project-status.md
- M  next.config.ts
- M  scripts/cutover-smoke.mjs

### Branch

- main

## 07/19/2026 20:15:06 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/smoke-runs/2026-06-07-cutover-readiness.md
- A	plans/2026-07-19-ship-plan.md

### Working Tree Snapshot

- A  docs/smoke-runs/2026-06-07-cutover-readiness.md
- A  plans/2026-07-19-ship-plan.md

### Branch

- chore/docs-session-wrap

## 07/19/2026 20:34:54 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	plans/2026-07-19-source-grounded-series-spec.md

### Working Tree Snapshot

- A  plans/2026-07-19-source-grounded-series-spec.md
- ?? docs/smoke-runs/2026-07-20-cutover-readiness.md

### Branch

- chore/docs-session-wrap

## 07/19/2026 20:48:39 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.env.local.example
- M	app/api/__tests__/e2e-mvp-flow.test.ts
- M	app/api/claim-map/__tests__/route.test.ts
- M	app/api/claim-map/route.ts
- M	app/api/long-form-draft/__tests__/route.test.ts
- M	app/api/long-form-draft/route.ts
- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	app/api/research-brief/__tests__/route.test.ts
- M	app/api/research-brief/route.ts
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- A	docs/smoke-runs/2026-07-20-cutover-readiness.md
- A	lib/pioneerAiRoute.ts
- M	plans/2026-07-19-source-grounded-series-spec.md
- M	proxy.ts

### Working Tree Snapshot

- M  .env.local.example
- M  app/api/__tests__/e2e-mvp-flow.test.ts
- M  app/api/claim-map/__tests__/route.test.ts
- M  app/api/claim-map/route.ts
- M  app/api/long-form-draft/__tests__/route.test.ts
- M  app/api/long-form-draft/route.ts
- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- M  app/api/research-brief/__tests__/route.test.ts
- M  app/api/research-brief/route.ts
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- A  docs/smoke-runs/2026-07-20-cutover-readiness.md
- A  lib/pioneerAiRoute.ts
- M  plans/2026-07-19-source-grounded-series-spec.md
- M  proxy.ts

### Branch

- fix/publish-gate-and-failclosed

## 07/19/2026 20:56:53 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	.env.local.example
- M	proxy.ts

### Working Tree Snapshot

- M  .env.local.example
- M  proxy.ts

### Branch

- fix/publish-gate-and-failclosed

## 07/19/2026 21:07:43 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	proxy.ts

### Working Tree Snapshot

- M  proxy.ts

### Branch

- fix/publish-gate-and-failclosed

## 07/20/2026 12:15:15 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/shell/Shell.tsx

### Working Tree Snapshot

- M  components/shell/Shell.tsx

### Branch

- fix/publish-gate-and-failclosed

## 07/20/2026 12:30:29 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx

### Branch

- fix/publish-gate-and-failclosed

## 07/20/2026 17:03:17 PDT

### Summary

- Touched auth or environment wiring.

### Staged Changes

- M	app/layout.tsx
- M	components/PersistedPublishingPanel.tsx
- A	components/shell/MarkdownPreview.tsx
- M	components/shell/VariantReviewPanel.tsx

### Working Tree Snapshot

- M  app/layout.tsx
- M  components/PersistedPublishingPanel.tsx
- A  components/shell/MarkdownPreview.tsx
- M  components/shell/VariantReviewPanel.tsx

### Branch

- fix/publish-gate-and-failclosed

## 07/21/2026 15:53:48 PDT

### Summary

- Touched auth or environment wiring.

### Staged Changes

- M	app/layout.tsx

### Working Tree Snapshot

- M  app/layout.tsx

### Branch

- fix/publish-gate-and-failclosed

## 07/21/2026 23:06:00 PDT

### Summary

- Added minimal preview sandbox seed (`publishing.seedPreviewWorkspace`) with prod-shaped fixtures for dev Convex only.
- Documented runbook in `docs/preview-seed.md` and CLI helper `scripts/seed-preview.mjs`.

### Staged Changes

- (pending commit)

### Branch

- fix/publish-gate-and-failclosed

## 07/21/2026 23:05:37 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.env.local.example
- M	convex/__tests__/publishing.test.ts
- A	convex/previewSeedData.ts
- M	convex/publishing.ts
- M	docs/changelog.md
- A	docs/preview-seed.md
- M	docs/project-status.md
- A	scripts/seed-preview.mjs

### Working Tree Snapshot

- M  .env.local.example
- M  convex/__tests__/publishing.test.ts
- A  convex/previewSeedData.ts
- M  convex/publishing.ts
- M  docs/changelog.md
- A  docs/preview-seed.md
- M  docs/project-status.md
- A  scripts/seed-preview.mjs

### Branch

- fix/publish-gate-and-failclosed

## 08/05/2026 16:42:49 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	components/PersistedPublishingPanel.tsx
- M	components/SocialConnectionsPanel.tsx
- M	lib/github.ts

### Working Tree Snapshot

- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- M  components/PersistedPublishingPanel.tsx
- M  components/SocialConnectionsPanel.tsx
- M  lib/github.ts

### Branch

- fix/publish-gate-and-failclosed

## 08/05/2026 16:58:27 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx

### Branch

- fix/publish-gate-and-failclosed

## 08/05/2026 22:59:19 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/ui/__tests__/Button.test.tsx
- M	components/ui/button.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/ui/__tests__/Button.test.tsx
- M  components/ui/button.tsx

### Branch

- fix/button-loading-open-pr

## 08/05/2026 23:13:34 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/ui/__tests__/Button.test.tsx
- M	components/ui/button.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/ui/__tests__/Button.test.tsx
- M  components/ui/button.tsx

### Branch

- fix/button-loading-open-pr

## 08/05/2026 23:57:54 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/ui/__tests__/Button.test.tsx
- M	components/ui/button.tsx

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/ui/__tests__/Button.test.tsx
- M  components/ui/button.tsx

### Branch

- fix/button-loading-open-pr

## 08/06/2026 00:30:54 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/ui/__tests__/Button.test.tsx
- M	components/ui/button.tsx
- M	docs/project-status.md

### Working Tree Snapshot

- M  components/ui/__tests__/Button.test.tsx
- M  components/ui/button.tsx
- M  docs/project-status.md

### Branch

- fix/button-loading-open-pr

## 08/06/2026 12:33:41 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched auth or environment wiring.

### Staged Changes

- M	.env.local.example
- M	app/api/__tests__/e2e-mvp-flow.test.ts
- M	app/api/claim-map/__tests__/route.test.ts
- M	app/api/long-form-draft/__tests__/route.test.ts
- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- M	app/api/research-brief/__tests__/route.test.ts
- M	app/layout.tsx
- M	components/BlogPostEditor/BlogPostEditor.tsx
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/ResearchApp.tsx
- M	components/SocialConnectionsPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/shell/Shell.tsx
- M	convex/__tests__/publishing.test.ts
- M	convex/publishing.ts
- M	docs/preview-seed.md
- M	lib/pioneerAiRoute.ts
- M	next.config.ts
- M	proxy.ts

### Working Tree Snapshot

- M  .env.local.example
- M  app/api/__tests__/e2e-mvp-flow.test.ts
- M  app/api/claim-map/__tests__/route.test.ts
- M  app/api/long-form-draft/__tests__/route.test.ts
- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- M  app/api/research-brief/__tests__/route.test.ts
- M  app/layout.tsx
- M  components/BlogPostEditor/BlogPostEditor.tsx
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/ResearchApp.tsx
- M  components/SocialConnectionsPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/shell/Shell.tsx
- M  convex/__tests__/publishing.test.ts
- M  convex/publishing.ts
- M  docs/preview-seed.md
- M  lib/pioneerAiRoute.ts
- M  next.config.ts
- M  proxy.ts

### Branch

- fix/publish-gate-and-failclosed

## 08/06/2026 12:35:22 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	app/api/publish/route.ts

### Working Tree Snapshot

- M  app/api/publish/route.ts

### Branch

- fix/publish-gate-and-failclosed

## 08/06/2026 12:44:25 PDT

### Summary

- Touched auth or environment wiring.

### Staged Changes

- M	.github/workflows/test.yml
- M	components/ConvexClientProvider.tsx
- M	components/shell/Shell.tsx

### Working Tree Snapshot

- M  .github/workflows/test.yml
- M  components/ConvexClientProvider.tsx
- M  components/shell/Shell.tsx

### Branch

- fix/publish-gate-and-failclosed

## 08/06/2026 12:44:59 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/ConvexClientProvider.test.tsx

### Working Tree Snapshot

- M  components/__tests__/ConvexClientProvider.test.tsx

### Branch

- fix/publish-gate-and-failclosed

## 08/06/2026 13:48:29 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	.github/workflows/test.yml

### Working Tree Snapshot

- M  .github/workflows/test.yml

### Branch

- fix/publish-gate-and-failclosed

## 08/06/2026 14:00:58 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/publishing.test.ts
- M	convex/_generated/api.d.ts
- A	convex/bufferLive.ts
- M	convex/publishing.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/publishing.test.ts
- M  convex/_generated/api.d.ts
- A  convex/bufferLive.ts
- M  convex/publishing.ts
- M  lib/providerAdapters.ts

### Branch

- feat/buffer-live-submit

## 08/06/2026 14:03:31 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	convex/__tests__/publishing.test.ts
- M	convex/bufferLive.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- M	lib/domain.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  convex/__tests__/publishing.test.ts
- M  convex/bufferLive.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- M  lib/domain.ts
- M  lib/providerAdapters.ts

### Branch

- feat/buffer-live-submit

## 08/06/2026 14:03:42 PDT

### Summary

- Rebased Buffer live LinkedIn submit onto main after merging PR #46 and ported live panel controls onto the compose/preview drawer.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	convex/bufferLive.ts
- M	convex/publishing.ts

### Working Tree Snapshot

- clean

### Branch

- feat/buffer-live-submit

## 09/06/2026 11:50:47 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/_generated/api.d.ts

### Working Tree Snapshot

- M  convex/_generated/api.d.ts
- ?? docs/eval/2026-08-06-parity-run.md

### Branch

- main

## 09/06/2026 11:50:47 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/eval/2026-08-06-parity-run.md

### Working Tree Snapshot

- A  docs/eval/2026-08-06-parity-run.md

### Branch

- main

## 09/06/2026 11:53:36 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/marketing-director/2026-08-06-revised-proposal.md

### Working Tree Snapshot

- A  docs/marketing-director/2026-08-06-revised-proposal.md

### Branch

- docs/marketing-director-revised-proposal

## 09/06/2026 12:30:59 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/smoke-runs/2026-09-06-buffer-live-proof.md

### Working Tree Snapshot

- A  docs/smoke-runs/2026-09-06-buffer-live-proof.md

### Branch

- main

## 09/06/2026 13:33:36 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	prototypes/66-paper-to-shape/README.md
- A	prototypes/66-paper-to-shape/index.html

### Working Tree Snapshot

- A  prototypes/66-paper-to-shape/README.md
- A  prototypes/66-paper-to-shape/index.html

### Branch

- wayfinder/prototype-66-paper-to-shape

## 09/06/2026 15:53:28 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	prototypes/66-paper-to-shape/README.md
- M	prototypes/66-paper-to-shape/index.html

### Working Tree Snapshot

- M  prototypes/66-paper-to-shape/README.md
- M  prototypes/66-paper-to-shape/index.html

### Branch

- wayfinder/prototype-66-feedback-pass

## 09/06/2026 18:38:18 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	prototypes/66-paper-to-shape/index.html

### Working Tree Snapshot

- M  prototypes/66-paper-to-shape/index.html

### Branch

- wayfinder/prototype-66-feedback-pass-2

## 09/06/2026 19:17:32 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	prototypes/67-lab-corpus-to-shape/README.md
- A	prototypes/67-lab-corpus-to-shape/index.html

### Working Tree Snapshot

- A  prototypes/67-lab-corpus-to-shape/README.md
- A  prototypes/67-lab-corpus-to-shape/index.html

### Branch

- wayfinder/prototype-67-lab-corpus

## 09/06/2026 20:29:47 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	prototypes/66-paper-to-shape/index.html
- M	prototypes/67-lab-corpus-to-shape/index.html

### Working Tree Snapshot

- M  prototypes/66-paper-to-shape/index.html
- M  prototypes/67-lab-corpus-to-shape/index.html

### Branch

- wayfinder/prototype-66-67-excerpt-metadata

## 09/06/2026 21:57:17 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	prototypes/66-paper-to-shape/index.html
- M	prototypes/67-lab-corpus-to-shape/index.html
- A	prototypes/68-shape-accept-placeholders/README.md
- A	prototypes/68-shape-accept-placeholders/index.html

### Working Tree Snapshot

- M  prototypes/66-paper-to-shape/index.html
- M  prototypes/67-lab-corpus-to-shape/index.html
- A  prototypes/68-shape-accept-placeholders/README.md
- A  prototypes/68-shape-accept-placeholders/index.html

### Branch

- wayfinder/prototype-68-placeholders

## 09/06/2026 22:04:13 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx

### Branch

- fix/flaky-open-pr-test-timeout

## 09/06/2026 22:40:16 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	prototypes/68-shape-accept-placeholders/README.md
- M	prototypes/68-shape-accept-placeholders/index.html

### Working Tree Snapshot

- M  prototypes/68-shape-accept-placeholders/README.md
- M  prototypes/68-shape-accept-placeholders/index.html

### Branch

- wayfinder/prototype-68-feedback-pass

## 09/06/2026 23:02:26 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/campaigns/2026-09-06-campaign-loop-spec.md
- M	docs/glossary.md

### Working Tree Snapshot

- A  docs/campaigns/2026-09-06-campaign-loop-spec.md
- M  docs/glossary.md

### Branch

- wayfinder/69-campaign-loop-spec

## 09/06/2026 23:51:11 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	convex/__tests__/campaigns.test.ts
- M	convex/_generated/api.d.ts
- A	convex/campaignAccess.ts
- A	convex/campaigns.ts
- A	convex/corpora.ts
- M	convex/schema.ts
- A	lib/__tests__/campaignGrounding.test.ts
- A	lib/campaignGrounding.ts

### Working Tree Snapshot

- A  convex/__tests__/campaigns.test.ts
- M  convex/_generated/api.d.ts
- A  convex/campaignAccess.ts
- A  convex/campaigns.ts
- A  convex/corpora.ts
- M  convex/schema.ts
- A  lib/__tests__/campaignGrounding.test.ts
- A  lib/campaignGrounding.ts

### Branch

- feat/c1-campaign-foundation

## 09/07/2026 00:09:52 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/api/campaigns/ingest-document/__tests__/route.test.ts
- A	app/api/campaigns/ingest-document/route.ts
- A	app/campaigns/page.tsx
- A	components/__tests__/CampaignsHome.test.tsx
- A	components/__tests__/ExcerptReviewList.test.tsx
- A	components/campaigns/CampaignsHome.tsx
- A	components/campaigns/ExcerptReviewList.tsx
- A	components/campaigns/IngestDocumentFlow.tsx
- A	components/campaigns/StartCampaignDialog.tsx
- M	components/shell/Shell.tsx
- M	convex/corpora.ts
- A	lib/__tests__/corpusExtract.test.ts
- A	lib/corpusExtract.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- A  app/api/campaigns/ingest-document/__tests__/route.test.ts
- A  app/api/campaigns/ingest-document/route.ts
- A  app/campaigns/page.tsx
- A  components/__tests__/CampaignsHome.test.tsx
- A  components/__tests__/ExcerptReviewList.test.tsx
- A  components/campaigns/CampaignsHome.tsx
- A  components/campaigns/ExcerptReviewList.tsx
- A  components/campaigns/IngestDocumentFlow.tsx
- A  components/campaigns/StartCampaignDialog.tsx
- M  components/shell/Shell.tsx
- M  convex/corpora.ts
- A  lib/__tests__/corpusExtract.test.ts
- A  lib/corpusExtract.ts
- M  package-lock.json
- M  package.json

### Branch

- feat/c2-document-ingest

## 09/07/2026 00:22:55 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/campaigns/[campaignId]/page.tsx
- A	components/__tests__/CampaignSession.test.tsx
- A	components/campaigns/CampaignSession.tsx
- A	components/campaigns/CitationChip.tsx
- A	convex/__tests__/campaignSession.test.ts
- M	convex/campaigns.ts
- M	convex/schema.ts
- A	lib/__tests__/campaignSuggestions.test.ts
- A	lib/campaignSuggestions.ts

### Working Tree Snapshot

- A  app/campaigns/[campaignId]/page.tsx
- A  components/__tests__/CampaignSession.test.tsx
- A  components/campaigns/CampaignSession.tsx
- A  components/campaigns/CitationChip.tsx
- A  convex/__tests__/campaignSession.test.ts
- M  convex/campaigns.ts
- M  convex/schema.ts
- A  lib/__tests__/campaignSuggestions.test.ts
- A  lib/campaignSuggestions.ts

### Branch

- feat/c3-campaign-session

## 09/07/2026 00:40:29 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/campaigns/[campaignId]/shape/page.tsx
- A	components/__tests__/CampaignShapeBuilder.test.tsx
- M	components/campaigns/CampaignSession.tsx
- A	components/campaigns/CampaignShapeBuilder.tsx
- A	components/campaigns/ChannelIcon.tsx
- A	convex/__tests__/campaignShape.test.ts
- M	convex/_generated/api.d.ts
- M	convex/campaignAccess.ts
- M	convex/campaigns.ts
- A	convex/shapes.ts
- A	lib/__tests__/campaignShapes.test.ts
- A	lib/campaignShapes.ts

### Working Tree Snapshot

- A  app/campaigns/[campaignId]/shape/page.tsx
- A  components/__tests__/CampaignShapeBuilder.test.tsx
- M  components/campaigns/CampaignSession.tsx
- A  components/campaigns/CampaignShapeBuilder.tsx
- A  components/campaigns/ChannelIcon.tsx
- A  convex/__tests__/campaignShape.test.ts
- M  convex/_generated/api.d.ts
- M  convex/campaignAccess.ts
- M  convex/campaigns.ts
- A  convex/shapes.ts
- A  lib/__tests__/campaignShapes.test.ts
- A  lib/campaignShapes.ts

### Branch

- feat/c4-campaign-shape

## 09/07/2026 00:48:45 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/campaigns/[campaignId]/drafts/page.tsx
- A	components/__tests__/DraftSetView.test.tsx
- M	components/campaigns/CampaignShapeBuilder.tsx
- A	components/campaigns/DraftSetView.tsx
- A	convex/__tests__/draftSet.test.ts
- M	convex/_generated/api.d.ts
- A	convex/draftSet.ts
- A	lib/__tests__/campaignDrafts.test.ts
- A	lib/campaignDrafts.ts

### Working Tree Snapshot

- A  app/campaigns/[campaignId]/drafts/page.tsx
- A  components/__tests__/DraftSetView.test.tsx
- M  components/campaigns/CampaignShapeBuilder.tsx
- A  components/campaigns/DraftSetView.tsx
- A  convex/__tests__/draftSet.test.ts
- M  convex/_generated/api.d.ts
- A  convex/draftSet.ts
- A  lib/__tests__/campaignDrafts.test.ts
- A  lib/campaignDrafts.ts

### Branch

- feat/c5-draft-set

## 09/07/2026 00:59:02 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/DraftSetView.test.tsx
- A	components/__tests__/ReviewPassesPanel.test.tsx
- M	components/campaigns/DraftSetView.tsx
- A	components/campaigns/ReviewPassesPanel.tsx
- A	convex/__tests__/cohesion.test.ts
- M	convex/_generated/api.d.ts
- A	convex/cohesion.ts
- A	lib/__tests__/cohesion.test.ts
- A	lib/cohesion.ts

### Working Tree Snapshot

- M  components/__tests__/DraftSetView.test.tsx
- A  components/__tests__/ReviewPassesPanel.test.tsx
- M  components/campaigns/DraftSetView.tsx
- A  components/campaigns/ReviewPassesPanel.tsx
- A  convex/__tests__/cohesion.test.ts
- M  convex/_generated/api.d.ts
- A  convex/cohesion.ts
- A  lib/__tests__/cohesion.test.ts
- A  lib/cohesion.ts

### Branch

- feat/c6-review-passes

## 09/07/2026 01:08:02 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/campaigns/[campaignId]/queue/page.tsx
- A	components/__tests__/ApprovalQueue.test.tsx
- A	components/campaigns/ApprovalQueue.tsx
- M	components/campaigns/DraftSetView.tsx
- A	convex/__tests__/queue.test.ts
- M	convex/_generated/api.d.ts
- A	convex/queue.ts

### Working Tree Snapshot

- A  app/campaigns/[campaignId]/queue/page.tsx
- A  components/__tests__/ApprovalQueue.test.tsx
- A  components/campaigns/ApprovalQueue.tsx
- M  components/campaigns/DraftSetView.tsx
- A  convex/__tests__/queue.test.ts
- M  convex/_generated/api.d.ts
- A  convex/queue.ts

### Branch

- feat/c7-approval-queue

## 09/07/2026 01:18:29 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	components/__tests__/CorpusExcerptReview.test.tsx
- M	components/campaigns/CampaignsHome.tsx
- A	components/campaigns/CorpusExcerptReview.tsx
- A	convex/__tests__/labImport.test.ts
- M	convex/corpora.ts
- M	convex/schema.ts
- A	lib/__tests__/labImport.test.ts
- A	lib/labImport.ts
- A	scripts/corpus-import.mjs

### Working Tree Snapshot

- A  components/__tests__/CorpusExcerptReview.test.tsx
- M  components/campaigns/CampaignsHome.tsx
- A  components/campaigns/CorpusExcerptReview.tsx
- A  convex/__tests__/labImport.test.ts
- M  convex/corpora.ts
- M  convex/schema.ts
- A  lib/__tests__/labImport.test.ts
- A  lib/labImport.ts
- A  scripts/corpus-import.mjs

### Branch

- feat/c7-approval-queue

## 09/07/2026 01:27:15 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	e2e/campaign-loop.spec.ts

### Working Tree Snapshot

-  M docs/project-status.md
-  M docs/spec.md
- A  e2e/campaign-loop.spec.ts
- ?? docs/smoke-runs/2026-09-07-campaign-loop-c1-c8.md

### Branch

- feat/c8-lab-journey

## 09/07/2026 01:31:55 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/smoke-runs/2026-09-07-campaign-loop-c1-c8.md
- M	e2e/campaign-loop.spec.ts

### Working Tree Snapshot

- A  docs/smoke-runs/2026-09-07-campaign-loop-c1-c8.md
- M  e2e/campaign-loop.spec.ts

### Branch

- feat/c8-lab-journey

## 09/07/2026 01:44:22 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/smoke-runs/2026-09-07-campaign-loop-c1-c8.md

### Working Tree Snapshot

- M  docs/smoke-runs/2026-09-07-campaign-loop-c1-c8.md

### Branch

- main

## 09/07/2026 16:07:10 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- No staged changes were present when the docs refresh ran.

### Working Tree Snapshot

-  M .env.local.example
-  M app/api/campaigns/ingest-document/route.ts
-  M components/__tests__/ApprovalQueue.test.tsx
-  M components/__tests__/CampaignSession.test.tsx
-  M components/__tests__/DraftSetView.test.tsx
-  M components/campaigns/ApprovalQueue.tsx
-  M components/campaigns/CampaignSession.tsx
-  M components/campaigns/CampaignShapeBuilder.tsx
-  M components/campaigns/CampaignsHome.tsx
-  M components/campaigns/DraftSetView.tsx
-  M components/campaigns/ExcerptReviewList.tsx
-  M components/campaigns/IngestDocumentFlow.tsx
-  M components/campaigns/ReviewPassesPanel.tsx
-  M convex/__tests__/campaignSession.test.ts
-  M convex/__tests__/campaignShape.test.ts
-  M convex/__tests__/campaigns.test.ts
-  M convex/__tests__/cohesion.test.ts
-  M convex/__tests__/draftSet.test.ts
-  M convex/__tests__/labImport.test.ts
-  M convex/__tests__/queue.test.ts
-  M convex/_generated/api.d.ts
-  M convex/campaigns.ts
-  M convex/cohesion.ts
-  M convex/corpora.ts
-  M convex/draftSet.ts
-  M convex/queue.ts
-  M convex/schema.ts
-  M convex/shapes.ts
-  M docs/glossary.md
-  M lib/__tests__/campaignGrounding.test.ts
-  M lib/__tests__/campaignShapes.test.ts
-  M lib/__tests__/labImport.test.ts
-  M lib/labImport.ts
-  M scripts/corpus-import.mjs
- ?? app/api/ops/lab-import/
- ?? convex/__tests__/excerptReview.test.ts
- ?? convex/__tests__/mockAck.test.ts
- ?? convex/mockAck.ts
- ?? convex/opsAudit.ts
- ?? docs/adr/0006-campaign-loop-cta-autofix-and-unreviewed-warning.md
- ?? lib/__tests__/urlGuard.test.ts
- ?? lib/campaignLabels.ts
- ?? lib/draftSetFingerprint.ts
- ?? lib/urlGuard.ts

### Branch

- main

## 09/08/2026 00:16:34 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- No staged changes were present when the docs refresh ran.

### Working Tree Snapshot

-  M .env.local.example
-  M app/api/campaigns/ingest-document/route.ts
-  M components/__tests__/ApprovalQueue.test.tsx
-  M components/__tests__/CampaignSession.test.tsx
-  M components/__tests__/DraftSetView.test.tsx
-  M components/__tests__/ExcerptReviewList.test.tsx
-  M components/campaigns/ApprovalQueue.tsx
-  M components/campaigns/CampaignSession.tsx
-  M components/campaigns/CampaignShapeBuilder.tsx
-  M components/campaigns/CampaignsHome.tsx
-  M components/campaigns/DraftSetView.tsx
-  M components/campaigns/ExcerptReviewList.tsx
-  M components/campaigns/IngestDocumentFlow.tsx
-  M components/campaigns/ReviewPassesPanel.tsx
-  M convex/__tests__/campaignSession.test.ts
-  M convex/__tests__/campaignShape.test.ts
-  M convex/__tests__/campaigns.test.ts
-  M convex/__tests__/cohesion.test.ts
-  M convex/__tests__/draftSet.test.ts
-  M convex/__tests__/labImport.test.ts
-  M convex/__tests__/queue.test.ts
-  M convex/_generated/api.d.ts
-  M convex/campaigns.ts
-  M convex/cohesion.ts
-  M convex/corpora.ts
-  M convex/draftSet.ts
-  M convex/queue.ts
-  M convex/schema.ts
-  M convex/shapes.ts
-  M docs/changelog.md
-  M docs/glossary.md
-  M docs/project-status.md
-  M lib/__tests__/campaignGrounding.test.ts
-  M lib/__tests__/campaignShapes.test.ts
-  M lib/__tests__/labImport.test.ts
-  M lib/labImport.ts
-  M scripts/corpus-import.mjs
- ?? app/api/ops/lab-import/
- ?? convex/__tests__/excerptReview.test.ts
- ?? convex/__tests__/mockAck.test.ts
- ?? convex/mockAck.ts
- ?? convex/opsAudit.ts
- ?? docs/adr/0006-campaign-loop-cta-autofix-and-unreviewed-warning.md
- ?? docs/adr/0007-no-primary-ranking-and-presave-split-merge.md
- ?? lib/__tests__/urlGuard.test.ts
- ?? lib/campaignLabels.ts
- ?? lib/draftSetFingerprint.ts
- ?? lib/urlGuard.ts
- ?? prototypes/69-campaign-hint-mockup/

### Branch

- main

## 09/08/2026 00:21:17 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.env.local.example
- M	app/api/campaigns/ingest-document/route.ts
- A	app/api/ops/lab-import/__tests__/route.test.ts
- A	app/api/ops/lab-import/route.ts
- M	components/__tests__/ApprovalQueue.test.tsx
- M	components/__tests__/CampaignSession.test.tsx
- M	components/__tests__/DraftSetView.test.tsx
- M	components/__tests__/ExcerptReviewList.test.tsx
- M	components/campaigns/ApprovalQueue.tsx
- M	components/campaigns/CampaignSession.tsx
- M	components/campaigns/CampaignShapeBuilder.tsx
- M	components/campaigns/CampaignsHome.tsx
- M	components/campaigns/DraftSetView.tsx
- M	components/campaigns/ExcerptReviewList.tsx
- M	components/campaigns/IngestDocumentFlow.tsx
- M	components/campaigns/ReviewPassesPanel.tsx
- M	convex/__tests__/campaignSession.test.ts
- M	convex/__tests__/campaignShape.test.ts
- M	convex/__tests__/campaigns.test.ts
- M	convex/__tests__/cohesion.test.ts
- M	convex/__tests__/draftSet.test.ts
- A	convex/__tests__/excerptReview.test.ts
- M	convex/__tests__/labImport.test.ts
- A	convex/__tests__/mockAck.test.ts
- M	convex/__tests__/queue.test.ts
- M	convex/_generated/api.d.ts
- M	convex/campaigns.ts
- M	convex/cohesion.ts
- M	convex/corpora.ts
- M	convex/draftSet.ts
- A	convex/mockAck.ts
- A	convex/opsAudit.ts
- M	convex/queue.ts
- M	convex/schema.ts
- M	convex/shapes.ts
- A	docs/adr/0006-campaign-loop-cta-autofix-and-unreviewed-warning.md
- A	docs/adr/0007-no-primary-ranking-and-presave-split-merge.md
- M	docs/changelog.md
- M	docs/glossary.md
- M	docs/project-status.md
- M	lib/__tests__/campaignGrounding.test.ts
- M	lib/__tests__/campaignShapes.test.ts
- M	lib/__tests__/labImport.test.ts
- A	lib/__tests__/urlGuard.test.ts
- A	lib/campaignLabels.ts
- A	lib/draftSetFingerprint.ts
- M	lib/labImport.ts
- A	lib/urlGuard.ts
- A	prototypes/69-campaign-hint-mockup/index.html
- M	scripts/corpus-import.mjs

### Working Tree Snapshot

- M  .env.local.example
- M  app/api/campaigns/ingest-document/route.ts
- A  app/api/ops/lab-import/__tests__/route.test.ts
- A  app/api/ops/lab-import/route.ts
- M  components/__tests__/ApprovalQueue.test.tsx
- M  components/__tests__/CampaignSession.test.tsx
- M  components/__tests__/DraftSetView.test.tsx
- M  components/__tests__/ExcerptReviewList.test.tsx
- M  components/campaigns/ApprovalQueue.tsx
- M  components/campaigns/CampaignSession.tsx
- M  components/campaigns/CampaignShapeBuilder.tsx
- M  components/campaigns/CampaignsHome.tsx
- M  components/campaigns/DraftSetView.tsx
- M  components/campaigns/ExcerptReviewList.tsx
- M  components/campaigns/IngestDocumentFlow.tsx
- M  components/campaigns/ReviewPassesPanel.tsx
- M  convex/__tests__/campaignSession.test.ts
- M  convex/__tests__/campaignShape.test.ts
- M  convex/__tests__/campaigns.test.ts
- M  convex/__tests__/cohesion.test.ts
- M  convex/__tests__/draftSet.test.ts
- A  convex/__tests__/excerptReview.test.ts
- M  convex/__tests__/labImport.test.ts
- A  convex/__tests__/mockAck.test.ts
- M  convex/__tests__/queue.test.ts
- M  convex/_generated/api.d.ts
- M  convex/campaigns.ts
- M  convex/cohesion.ts
- M  convex/corpora.ts
- M  convex/draftSet.ts
- A  convex/mockAck.ts
- A  convex/opsAudit.ts
- M  convex/queue.ts
- M  convex/schema.ts
- M  convex/shapes.ts
- A  docs/adr/0006-campaign-loop-cta-autofix-and-unreviewed-warning.md
- A  docs/adr/0007-no-primary-ranking-and-presave-split-merge.md
- M  docs/changelog.md
- M  docs/glossary.md
- M  docs/project-status.md
- M  lib/__tests__/campaignGrounding.test.ts
- M  lib/__tests__/campaignShapes.test.ts
- M  lib/__tests__/labImport.test.ts
- A  lib/__tests__/urlGuard.test.ts
- A  lib/campaignLabels.ts
- A  lib/draftSetFingerprint.ts
- M  lib/labImport.ts
- A  lib/urlGuard.ts
- A  prototypes/69-campaign-hint-mockup/index.html
- M  scripts/corpus-import.mjs

### Branch

- main

## 09/14/2026 15:37:43 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	lib/__tests__/labImport.test.ts

### Working Tree Snapshot

- M  lib/__tests__/labImport.test.ts
- ?? docs/reviews/

### Branch

- main

## 09/14/2026 15:54:01 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	app/api/ops/lab-import/route.ts
- M	app/api/ops/validate-workflow/route.ts
- M	convex/__tests__/mockAck.test.ts
- M	convex/mockAck.ts
- M	convex/posts.ts
- M	convex/schema.ts
- M	convex/settings.ts
- A	lib/opsSecret.ts
- M	proxy.ts
- M	scripts/corpus-import.mjs

### Working Tree Snapshot

- M  app/api/ops/lab-import/route.ts
- M  app/api/ops/validate-workflow/route.ts
- M  convex/__tests__/mockAck.test.ts
- M  convex/mockAck.ts
- M  convex/posts.ts
- M  convex/schema.ts
- M  convex/settings.ts
- A  lib/opsSecret.ts
- M  proxy.ts
- M  scripts/corpus-import.mjs

### Branch

- fix/audit-security

## 09/14/2026 16:07:23 PDT

### Summary

- Touched the workflow board or editorial workflow logic.
- Touched the captured ideas experience.

### Staged Changes

- M	components/campaigns/ExcerptReviewList.tsx
- M	convex/backfill.ts
- M	convex/bufferLive.ts
- M	convex/campaignAccess.ts
- M	convex/cohesion.ts
- M	convex/ideas.ts
- M	convex/posts.ts
- M	convex/publishing.ts
- M	convex/queue.ts
- M	convex/research.ts
- M	convex/v2Migration.ts
- M	convex/workflow.ts
- M	eslint.config.mjs
- A	lib/approvalGate.ts
- M	lib/domain.ts
- A	lib/formatYmd.ts
- A	lib/sanitize.ts

### Working Tree Snapshot

- M  components/campaigns/ExcerptReviewList.tsx
- M  convex/backfill.ts
- M  convex/bufferLive.ts
- M  convex/campaignAccess.ts
- M  convex/cohesion.ts
- M  convex/ideas.ts
- M  convex/posts.ts
- M  convex/publishing.ts
- M  convex/queue.ts
- M  convex/research.ts
- M  convex/v2Migration.ts
- M  convex/workflow.ts
- M  eslint.config.mjs
- A  lib/approvalGate.ts
- M  lib/domain.ts
- A  lib/formatYmd.ts
- A  lib/sanitize.ts

### Branch

- fix/audit-consolidation

## 09/14/2026 16:23:24 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	app/error.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/CampaignShapeBuilder.test.tsx
- M	components/__tests__/DraftSetView.test.tsx
- M	components/__tests__/ExcerptReviewList.test.tsx
- M	components/__tests__/ReviewPassesPanel.test.tsx
- M	components/campaigns/ApprovalQueue.tsx
- M	components/campaigns/CampaignSession.tsx
- M	components/campaigns/CampaignShapeBuilder.tsx
- M	components/campaigns/CampaignsHome.tsx
- M	components/campaigns/CitationChip.tsx
- M	components/campaigns/CorpusExcerptReview.tsx
- M	components/campaigns/DraftSetView.tsx
- M	components/campaigns/ExcerptReviewList.tsx
- M	components/campaigns/IngestDocumentFlow.tsx
- M	components/campaigns/ReviewPassesPanel.tsx
- A	components/campaigns/useToast.tsx
- M	convex/draftSet.ts

### Working Tree Snapshot

- A  app/error.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/CampaignShapeBuilder.test.tsx
- M  components/__tests__/DraftSetView.test.tsx
- M  components/__tests__/ExcerptReviewList.test.tsx
- M  components/__tests__/ReviewPassesPanel.test.tsx
- M  components/campaigns/ApprovalQueue.tsx
- M  components/campaigns/CampaignSession.tsx
- M  components/campaigns/CampaignShapeBuilder.tsx
- M  components/campaigns/CampaignsHome.tsx
- M  components/campaigns/CitationChip.tsx
- M  components/campaigns/CorpusExcerptReview.tsx
- M  components/campaigns/DraftSetView.tsx
- M  components/campaigns/ExcerptReviewList.tsx
- M  components/campaigns/IngestDocumentFlow.tsx
- M  components/campaigns/ReviewPassesPanel.tsx
- A  components/campaigns/useToast.tsx
- M  convex/draftSet.ts

### Branch

- fix/audit-ui-fixes

## 09/14/2026 16:38:47 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/CampaignSession.test.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/campaigns/CampaignSession.tsx
- M	components/campaigns/CorpusExcerptReview.tsx
- M	convex/__tests__/campaignSession.test.ts
- M	convex/bufferLive.ts
- M	convex/campaigns.ts
- M	convex/corpora.ts
- A	convex/crons.ts
- M	convex/publishing.ts
- M	convex/schema.ts

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/CampaignSession.test.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/campaigns/CampaignSession.tsx
- M  components/campaigns/CorpusExcerptReview.tsx
- M  convex/__tests__/campaignSession.test.ts
- M  convex/bufferLive.ts
- M  convex/campaigns.ts
- M  convex/corpora.ts
- A  convex/crons.ts
- M  convex/publishing.ts
- M  convex/schema.ts

### Branch

- fix/audit-query-perf

## 09/14/2026 16:57:58 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.env.local.example
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/campaigns/ApprovalQueue.tsx
- M	components/campaigns/ReviewPassesPanel.tsx
- M	convex/__tests__/campaignSession.test.ts
- M	convex/_generated/api.d.ts
- M	convex/campaigns.ts
- M	convex/publishing.ts
- M	convex/queue.ts
- M	convex/schema.ts
- A	convex/v2Storage.ts
- M	docs/ops-runbook.md
- M	lib/__tests__/cohesion.test.ts
- M	lib/cohesion.ts
- M	lib/domain.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  .env.local.example
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/campaigns/ApprovalQueue.tsx
- M  components/campaigns/ReviewPassesPanel.tsx
- M  convex/__tests__/campaignSession.test.ts
- M  convex/_generated/api.d.ts
- M  convex/campaigns.ts
- M  convex/publishing.ts
- M  convex/queue.ts
- M  convex/schema.ts
- A  convex/v2Storage.ts
- M  docs/ops-runbook.md
- M  lib/__tests__/cohesion.test.ts
- M  lib/cohesion.ts
- M  lib/domain.ts
- M  lib/providerAdapters.ts

### Branch

- feat/audit-decisions

## 09/15/2026 15:34:30 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/reviews/2026-09-14-architecture-review.md
- A	docs/reviews/2026-09-14-code-review.md
- A	docs/reviews/2026-09-14-ui-ux-audit.md

### Working Tree Snapshot

- A  docs/reviews/2026-09-14-architecture-review.md
- A  docs/reviews/2026-09-14-code-review.md
- A  docs/reviews/2026-09-14-ui-ux-audit.md

### Branch

- main

## 09/15/2026 15:36:22 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/_generated/api.d.ts

### Working Tree Snapshot

- M  convex/_generated/api.d.ts

### Branch

- main

## 09/28/2026 17:39:34 PDT

### Summary

- Touched AI assistant request or prompt plumbing.

### Staged Changes

- M	app/api/llm/__tests__/route.test.ts
- M	app/api/llm/route.ts
- M	components/AIAssistant/AIAssistant.tsx
- M	components/EditorChat/EditorChat.tsx
- M	components/ResearchApp.tsx
- M	lib/__tests__/cortex.test.ts
- M	lib/cortex.ts
- M	lib/domain.ts
- A	lib/voicePacks/index.ts
- A	lib/voicePacks/jakePersonalVoice.ts

### Working Tree Snapshot

- M  app/api/llm/__tests__/route.test.ts
- M  app/api/llm/route.ts
- M  components/AIAssistant/AIAssistant.tsx
- M  components/EditorChat/EditorChat.tsx
- M  components/ResearchApp.tsx
- M  lib/__tests__/cortex.test.ts
- M  lib/cortex.ts
- M  lib/domain.ts
- A  lib/voicePacks/index.ts
- A  lib/voicePacks/jakePersonalVoice.ts

### Branch

- feat/jake-voice-profile

## 09/29/2026 15:07:03 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/IdeaDetail/IdeaDetail.tsx
- M	components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/shell/Shell.tsx

### Working Tree Snapshot

- M  components/IdeaDetail/IdeaDetail.tsx
- M  components/IdeaDetail/__tests__/IdeaDetail.test.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/shell/Shell.tsx

### Branch

- codex/publishing-navigation

## 09/29/2026 20:37:59 PDT

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	convex/__tests__/publishing.test.ts
- M	convex/bufferLive.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- M	lib/__tests__/providerAdapters.test.ts
- M	lib/domain.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  convex/__tests__/publishing.test.ts
- M  convex/bufferLive.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- M  lib/__tests__/providerAdapters.test.ts
- M  lib/domain.ts
- M  lib/providerAdapters.ts

### Branch

- codex/linkedin-first-comment

## 09/30/2026 02:27:52 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched auth or environment wiring.

### Staged Changes

- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- A	components/BlogExportPreview.tsx
- M	components/ConvexClientProvider.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- A	convex.json
- A	convex/__tests__/blogExport.test.ts
- M	convex/__tests__/queue.test.ts
- M	convex/_generated/api.d.ts
- A	convex/blogHero.ts
- A	convex/blogValidators.ts
- M	convex/githubPrSync.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- A	docs/epic-97-progress.md
- A	e2e/blog-export.spec.ts
- M	lib/__tests__/github.test.ts
- A	lib/__tests__/prepareBlogHero.test.ts
- A	lib/blogContract.ts
- M	lib/github.ts
- A	lib/prepareBlogHero.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
- A  components/BlogExportPreview.tsx
- M  components/ConvexClientProvider.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- A  convex.json
- A  convex/__tests__/blogExport.test.ts
- M  convex/__tests__/queue.test.ts
- M  convex/_generated/api.d.ts
- A  convex/blogHero.ts
- A  convex/blogValidators.ts
- M  convex/githubPrSync.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  docs/epic-97-progress.md
- A  e2e/blog-export.spec.ts
- M  lib/__tests__/github.test.ts
- A  lib/__tests__/prepareBlogHero.test.ts
- A  lib/blogContract.ts
- M  lib/github.ts
- A  lib/prepareBlogHero.ts
- M  package-lock.json
- M  package.json

### Branch

- codex/epic-97-blog-contract

## 09/30/2026 02:41:12 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched the main dashboard surfaces.

### Staged Changes

- M	app/page.tsx
- A	app/series/page.tsx
- M	components/PersistedPublishingPanel.tsx
- A	components/SeriesWorkspace.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/shell/Shell.tsx
- A	convex/__tests__/series.test.ts
- M	convex/_generated/api.d.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- A	convex/series.ts
- M	docs/epic-97-progress.md
- A	e2e/series.spec.ts

### Working Tree Snapshot

- M  app/page.tsx
- A  app/series/page.tsx
- M  components/PersistedPublishingPanel.tsx
- A  components/SeriesWorkspace.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/shell/Shell.tsx
- A  convex/__tests__/series.test.ts
- M  convex/_generated/api.d.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  convex/series.ts
- M  docs/epic-97-progress.md
- A  e2e/series.spec.ts

### Branch

- codex/epic-97-series-foundation

## 09/30/2026 03:19:52 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	components/BufferDestinationPanel.tsx
- A	components/DeliveryReceiptPanel.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/SocialConnectionsPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- A	convex/__tests__/bufferFoundations.test.ts
- M	convex/__tests__/publishing.test.ts
- M	convex/_generated/api.d.ts
- A	convex/bufferDelivery.ts
- A	convex/bufferDestinations.ts
- M	convex/bufferLive.ts
- A	convex/bufferValidators.ts
- M	convex/crons.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- M	docs/epic-97-progress.md
- A	e2e/buffer-foundations.spec.ts
- A	lib/__tests__/bufferContracts.test.ts
- M	lib/__tests__/providerAdapters.test.ts
- A	lib/bufferContracts.ts
- M	lib/domain.ts
- M	lib/providerAdapters.ts
- A	lib/socialPayload.ts
- A	vercel.json

### Working Tree Snapshot

- A  components/BufferDestinationPanel.tsx
- A  components/DeliveryReceiptPanel.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/SocialConnectionsPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- A  convex/__tests__/bufferFoundations.test.ts
- M  convex/__tests__/publishing.test.ts
- M  convex/_generated/api.d.ts
- A  convex/bufferDelivery.ts
- A  convex/bufferDestinations.ts
- M  convex/bufferLive.ts
- A  convex/bufferValidators.ts
- M  convex/crons.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- M  docs/epic-97-progress.md
- A  e2e/buffer-foundations.spec.ts
- A  lib/__tests__/bufferContracts.test.ts
- M  lib/__tests__/providerAdapters.test.ts
- A  lib/bufferContracts.ts
- M  lib/domain.ts
- M  lib/providerAdapters.ts
- A  lib/socialPayload.ts
- A  vercel.json

### Branch

- codex/epic-97-buffer-foundations

## 09/30/2026 03:51:16 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	app/queue/page.tsx
- M	components/BufferDestinationPanel.tsx
- A	components/QueuePlanningPanel.tsx
- M	components/SeriesWorkspace.tsx
- M	components/shell/Shell.tsx
- A	convex/__tests__/queuePlanning.test.ts
- M	convex/_generated/api.d.ts
- M	convex/bufferLive.ts
- M	convex/publishing.ts
- A	convex/queuePlanning.ts
- A	convex/queueValidators.ts
- M	convex/schema.ts
- M	docs/epic-97-progress.md
- A	e2e/queue-planning.spec.ts
- A	lib/__tests__/queueCapacity.test.ts
- M	lib/bufferContracts.ts
- M	lib/providerAdapters.ts
- A	lib/queueCapacity.ts
- A	lib/readBufferQueue.ts
- A	lib/schedules.ts

### Working Tree Snapshot

- A  app/queue/page.tsx
- M  components/BufferDestinationPanel.tsx
- A  components/QueuePlanningPanel.tsx
- M  components/SeriesWorkspace.tsx
- M  components/shell/Shell.tsx
- A  convex/__tests__/queuePlanning.test.ts
- M  convex/_generated/api.d.ts
- M  convex/bufferLive.ts
- M  convex/publishing.ts
- A  convex/queuePlanning.ts
- A  convex/queueValidators.ts
- M  convex/schema.ts
- M  docs/epic-97-progress.md
- A  e2e/queue-planning.spec.ts
- A  lib/__tests__/queueCapacity.test.ts
- M  lib/bufferContracts.ts
- M  lib/providerAdapters.ts
- A  lib/queueCapacity.ts
- A  lib/readBufferQueue.ts
- A  lib/schedules.ts

### Branch

- codex/epic-97-capacity-planning

## 09/30/2026 04:18:24 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	components/PreparedPackageImport.tsx
- M	components/SeriesWorkspace.tsx
- A	convex/__tests__/preparedImports.test.ts
- M	convex/_generated/api.d.ts
- A	convex/preparedImportActions.ts
- A	convex/preparedImports.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- M	docs/epic-97-progress.md
- A	docs/examples/prepared-series-v1.json
- A	docs/prepared-series-packages.md
- A	e2e/prepared-import.spec.ts
- A	lib/preparedPackage.ts

### Working Tree Snapshot

- A  components/PreparedPackageImport.tsx
- M  components/SeriesWorkspace.tsx
- A  convex/__tests__/preparedImports.test.ts
- M  convex/_generated/api.d.ts
- A  convex/preparedImportActions.ts
- A  convex/preparedImports.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- M  docs/epic-97-progress.md
- A  docs/examples/prepared-series-v1.json
- A  docs/prepared-series-packages.md
- A  e2e/prepared-import.spec.ts
- A  lib/preparedPackage.ts

### Branch

- codex/epic-97-prepared-import

## 09/30/2026 05:09:50 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	components/ArticleDependencyPanel.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/SeriesWorkspace.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- A	convex/__tests__/articleDependencies.test.ts
- M	convex/__tests__/publishing.test.ts
- M	convex/__tests__/queuePlanning.test.ts
- M	convex/_generated/api.d.ts
- A	convex/articleDependencies.ts
- A	convex/articlePublication.ts
- A	convex/articleValidators.ts
- M	convex/bufferDestinations.ts
- M	convex/publishing.ts
- M	convex/queuePlanning.ts
- M	convex/schema.ts
- M	convex/series.ts
- M	docs/epic-97-progress.md
- A	e2e/article-dependencies.spec.ts
- A	lib/__tests__/articlePublication.test.ts
- A	lib/articleAvailability.ts
- A	lib/articleContracts.ts
- A	lib/articlePublication.ts
- M	lib/socialPayload.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- A  components/ArticleDependencyPanel.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/SeriesWorkspace.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- A  convex/__tests__/articleDependencies.test.ts
- M  convex/__tests__/publishing.test.ts
- M  convex/__tests__/queuePlanning.test.ts
- M  convex/_generated/api.d.ts
- A  convex/articleDependencies.ts
- A  convex/articlePublication.ts
- A  convex/articleValidators.ts
- M  convex/bufferDestinations.ts
- M  convex/publishing.ts
- M  convex/queuePlanning.ts
- M  convex/schema.ts
- M  convex/series.ts
- M  docs/epic-97-progress.md
- A  e2e/article-dependencies.spec.ts
- A  lib/__tests__/articlePublication.test.ts
- A  lib/articleAvailability.ts
- A  lib/articleContracts.ts
- A  lib/articlePublication.ts
- M  lib/socialPayload.ts
- M  package-lock.json
- M  package.json

### Branch

- codex/epic-97-article-dependencies

## 09/30/2026 05:26:28 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	components/SeriesReviewPanel.tsx
- M	components/SeriesWorkspace.tsx
- A	convex/__tests__/seriesReview.test.ts
- M	convex/_generated/api.d.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- A	convex/seriesReview.ts
- M	docs/epic-97-progress.md
- A	e2e/series-review.spec.ts

### Working Tree Snapshot

- A  components/SeriesReviewPanel.tsx
- M  components/SeriesWorkspace.tsx
- A  convex/__tests__/seriesReview.test.ts
- M  convex/_generated/api.d.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  convex/seriesReview.ts
- M  docs/epic-97-progress.md
- A  e2e/series-review.spec.ts

### Branch

- codex/epic-97-batch-approval

## 09/30/2026 06:40:14 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/QueuePlanningPanel.tsx
- A	components/QueueReleasePanel.tsx
- M	convex/__tests__/articleDependencies.test.ts
- M	convex/__tests__/bufferFoundations.test.ts
- M	convex/__tests__/publishing.test.ts
- M	convex/__tests__/queuePlanning.test.ts
- A	convex/__tests__/queueRelease.test.ts
- M	convex/_generated/api.d.ts
- A	convex/bufferAttempts.ts
- M	convex/bufferDelivery.ts
- M	convex/bufferLive.ts
- M	convex/publishing.ts
- A	convex/queueDispatch.ts
- M	convex/queuePlanning.ts
- A	convex/queueRelease.ts
- M	convex/schema.ts
- M	docs/epic-97-progress.md
- A	e2e/queue-release.spec.ts
- A	lib/__tests__/deliverySummary.test.ts
- A	lib/deliverySummary.ts
- M	lib/providerAdapters.ts
- A	test-support/queueCapacityFixture.ts

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/QueuePlanningPanel.tsx
- A  components/QueueReleasePanel.tsx
- M  convex/__tests__/articleDependencies.test.ts
- M  convex/__tests__/bufferFoundations.test.ts
- M  convex/__tests__/publishing.test.ts
- M  convex/__tests__/queuePlanning.test.ts
- A  convex/__tests__/queueRelease.test.ts
- M  convex/_generated/api.d.ts
- A  convex/bufferAttempts.ts
- M  convex/bufferDelivery.ts
- M  convex/bufferLive.ts
- M  convex/publishing.ts
- A  convex/queueDispatch.ts
- M  convex/queuePlanning.ts
- A  convex/queueRelease.ts
- M  convex/schema.ts
- M  docs/epic-97-progress.md
- A  e2e/queue-release.spec.ts
- A  lib/__tests__/deliverySummary.test.ts
- A  lib/deliverySummary.ts
- M  lib/providerAdapters.ts
- A  test-support/queueCapacityFixture.ts

### Branch

- codex/epic-97-reviewed-queue

## 09/30/2026 12:14:18 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	.github/workflows/test.yml
- A	convex/tsconfig.json
- M	docs/epic-97-progress.md
- M	lib/__tests__/articlePublication.test.ts

### Working Tree Snapshot

- M  .github/workflows/test.yml
- A  convex/tsconfig.json
- M  docs/epic-97-progress.md
- M  lib/__tests__/articlePublication.test.ts

### Branch

- codex/epic-97-reviewed-queue

## 09/30/2026 08:18:02 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched auth or environment wiring.

### Staged Changes

- A	app/api/blog-pr-status/__tests__/route.test.ts
- M	app/api/blog-pr-status/route.ts
- M	app/api/publish/__tests__/route.test.ts
- M	app/api/publish/route.ts
- A	convex.json
- A	convex/README.md
- M	convex/__tests__/helpers/mockMutationCtx.ts
- A	convex/__tests__/visualExports.test.ts
- A	convex/__tests__/visualFigures.test.ts
- A	convex/__tests__/visualLinkedEvidence.test.ts
- A	convex/__tests__/visualProfiles.test.ts
- A	convex/__tests__/visualPublication.test.ts
- A	convex/__tests__/visualPublishingIntegration.test.ts
- A	convex/__tests__/visualWorkflow.test.ts
- M	convex/_generated/api.d.ts
- M	convex/campaignAccess.ts
- M	convex/posts.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- A	convex/tsconfig.json
- M	convex/v2Storage.ts
- A	convex/visualExports.ts
- A	convex/visualFigureTables.ts
- A	convex/visualFigures.ts
- A	convex/visualLinkedEvidence.ts
- A	convex/visualProfileTables.ts
- A	convex/visualProfiles.ts
- A	convex/visualPublication.ts
- A	convex/visualStorageAccess.ts
- A	convex/visualStorageTables.ts
- A	convex/visualWorkflow.ts
- A	convex/visualWorkflowTables.ts
- M	lib/__tests__/github.test.ts
- A	lib/__tests__/localFixtureAuth.test.ts
- A	lib/__tests__/visualExport.test.ts
- A	lib/__tests__/visualFigures.test.ts
- A	lib/__tests__/visualProfile.test.ts
- A	lib/__tests__/visualProviders.test.ts
- A	lib/__tests__/visualWorkflow.test.ts
- M	lib/github.ts
- A	lib/localFixtureAuth.ts
- A	lib/publicationReview.ts
- A	lib/visualExport.ts
- A	lib/visualFigures.ts
- A	lib/visualProfile.ts
- A	lib/visualProviders.ts
- A	lib/visualSeed/README.md
- A	lib/visualSeed/final-direction-prompts.json
- A	lib/visualSeed/index.ts
- A	lib/visualSeed/manifest.json
- A	lib/visualSeed/prompting-lessons.json
- A	lib/visualSeed/source-document.json
- A	lib/visualWorkflow.ts
- M	package-lock.json
- M	package.json

### Working Tree Snapshot

- A  app/api/blog-pr-status/__tests__/route.test.ts
- M  app/api/blog-pr-status/route.ts
- M  app/api/publish/__tests__/route.test.ts
- M  app/api/publish/route.ts
-  M components/BlogPostEditor/BlogPostEditor.tsx
-  M components/BlogPostEditor/__tests__/BlogPostEditor.test.tsx
-  M components/ConvexClientProvider.tsx
-  M components/FullScreenEditor/FullScreenEditor.tsx
-  M components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
-  M components/PersistedPublishingPanel.tsx
-  M components/__tests__/ConvexClientProvider.test.tsx
-  M components/__tests__/PersistedPublishingPanel.test.tsx
- A  convex.json
- A  convex/README.md
- M  convex/__tests__/helpers/mockMutationCtx.ts
- A  convex/__tests__/visualExports.test.ts
- A  convex/__tests__/visualFigures.test.ts
- A  convex/__tests__/visualLinkedEvidence.test.ts
- A  convex/__tests__/visualProfiles.test.ts
- A  convex/__tests__/visualPublication.test.ts
- A  convex/__tests__/visualPublishingIntegration.test.ts
- A  convex/__tests__/visualWorkflow.test.ts
- M  convex/_generated/api.d.ts
- M  convex/campaignAccess.ts
- M  convex/posts.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  convex/tsconfig.json
- M  convex/v2Storage.ts
- A  convex/visualExports.ts
- A  convex/visualFigureTables.ts
- A  convex/visualFigures.ts
- A  convex/visualLinkedEvidence.ts
- A  convex/visualProfileTables.ts
- A  convex/visualProfiles.ts
- A  convex/visualPublication.ts
- A  convex/visualStorageAccess.ts
- A  convex/visualStorageTables.ts
- A  convex/visualWorkflow.ts
- A  convex/visualWorkflowTables.ts
-  M eslint.config.mjs
- M  lib/__tests__/github.test.ts
- A  lib/__tests__/localFixtureAuth.test.ts
- A  lib/__tests__/visualExport.test.ts
- A  lib/__tests__/visualFigures.test.ts
- A  lib/__tests__/visualProfile.test.ts
- A  lib/__tests__/visualProviders.test.ts
- A  lib/__tests__/visualWorkflow.test.ts
- M  lib/github.ts
- A  lib/localFixtureAuth.ts
- A  lib/publicationReview.ts
- A  lib/visualExport.ts
- A  lib/visualFigures.ts
- A  lib/visualProfile.ts
- A  lib/visualProviders.ts
- A  lib/visualSeed/README.md
- A  lib/visualSeed/final-direction-prompts.json
- A  lib/visualSeed/index.ts
- A  lib/visualSeed/manifest.json
- A  lib/visualSeed/prompting-lessons.json
- A  lib/visualSeed/source-document.json
- A  lib/visualWorkflow.ts
- M  package-lock.json
- M  package.json
- ?? components/EditorialFigurePanel.tsx
- ?? components/EditorialVisualPanel.tsx
- ?? components/LinkedFigureEvidencePanel.tsx
- ?? components/__tests__/EditorialFigurePanel.test.tsx
- ?? components/__tests__/EditorialVisualPanel.test.tsx
- ?? components/__tests__/LinkedFigureEvidencePanel.test.tsx
- ?? docs/editorial-visuals/
- ?? scripts/export-local-visual-fixture.mjs
- ?? scripts/import-visual-seed.mjs
- ?? scripts/publish-visual-tickets.py
- ?? scripts/visual-fixture-issuer.mjs
- ?? scripts/visual-fixture-rehearsal.mjs
- ?? scripts/visual-linked-fixture-rehearsal.mjs
- ?? scripts/visual-provider-qualification-packet.py
- ?? scripts/visual-provider-qualification-packet.test.py

### Branch

- feat/editorial-visual-generation

## 09/30/2026 08:22:03 PDT

### Summary

- Updated repository documentation and handoff records.
- Touched auth or environment wiring.

### Staged Changes

- M	components/BlogPostEditor/BlogPostEditor.tsx
- M	components/BlogPostEditor/__tests__/BlogPostEditor.test.tsx
- M	components/ConvexClientProvider.tsx
- A	components/EditorialFigurePanel.tsx
- A	components/EditorialVisualPanel.tsx
- M	components/FullScreenEditor/FullScreenEditor.tsx
- M	components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A	components/LinkedFigureEvidencePanel.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/ConvexClientProvider.test.tsx
- A	components/__tests__/EditorialFigurePanel.test.tsx
- A	components/__tests__/EditorialVisualPanel.test.tsx
- A	components/__tests__/LinkedFigureEvidencePanel.test.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	eslint.config.mjs

### Working Tree Snapshot

- M  components/BlogPostEditor/BlogPostEditor.tsx
- M  components/BlogPostEditor/__tests__/BlogPostEditor.test.tsx
- M  components/ConvexClientProvider.tsx
- A  components/EditorialFigurePanel.tsx
- A  components/EditorialVisualPanel.tsx
- M  components/FullScreenEditor/FullScreenEditor.tsx
- M  components/FullScreenEditor/__tests__/FullScreenEditor.test.tsx
- A  components/LinkedFigureEvidencePanel.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/ConvexClientProvider.test.tsx
- A  components/__tests__/EditorialFigurePanel.test.tsx
- A  components/__tests__/EditorialVisualPanel.test.tsx
- A  components/__tests__/LinkedFigureEvidencePanel.test.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  eslint.config.mjs
- ?? docs/editorial-visuals/
- ?? scripts/export-local-visual-fixture.mjs
- ?? scripts/import-visual-seed.mjs
- ?? scripts/publish-visual-tickets.py
- ?? scripts/visual-fixture-issuer.mjs
- ?? scripts/visual-fixture-rehearsal.mjs
- ?? scripts/visual-linked-fixture-rehearsal.mjs
- ?? scripts/visual-provider-qualification-packet.py
- ?? scripts/visual-provider-qualification-packet.test.py

### Branch

- feat/editorial-visual-generation

## 09/30/2026 08:29:27 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/editorial-visuals/PROGRESS.md
- A	docs/editorial-visuals/figures.md
- A	docs/editorial-visuals/fixture-rehearsal.md
- A	docs/editorial-visuals/issues.json
- A	docs/editorial-visuals/linked-evidence.md
- A	docs/editorial-visuals/linked-fixture-rehearsal.md
- A	docs/editorial-visuals/profile-contract.md
- A	docs/editorial-visuals/providers/contracts.md
- A	docs/editorial-visuals/providers/qualification-packet.json
- A	docs/editorial-visuals/providers/review-dispositions.md
- A	docs/editorial-visuals/providers/tdd-receipts.md
- A	docs/editorial-visuals/publication-action.md
- A	docs/editorial-visuals/reader-rehearsal.md
- A	docs/editorial-visuals/release-preflight.md
- A	docs/editorial-visuals/ui.md
- A	docs/editorial-visuals/workflow-contract.md
- A	docs/editorial-visuals/workflow-tdd-receipts.md
- A	scripts/export-local-visual-fixture.mjs
- A	scripts/import-visual-seed.mjs
- A	scripts/publish-visual-tickets.py
- A	scripts/visual-fixture-issuer.mjs
- A	scripts/visual-fixture-rehearsal.mjs
- A	scripts/visual-linked-fixture-rehearsal.mjs
- A	scripts/visual-provider-qualification-packet.py
- A	scripts/visual-provider-qualification-packet.test.py

### Working Tree Snapshot

- A  docs/editorial-visuals/PROGRESS.md
- A  docs/editorial-visuals/figures.md
- A  docs/editorial-visuals/fixture-rehearsal.md
- A  docs/editorial-visuals/issues.json
- A  docs/editorial-visuals/linked-evidence.md
- A  docs/editorial-visuals/linked-fixture-rehearsal.md
- A  docs/editorial-visuals/profile-contract.md
- A  docs/editorial-visuals/providers/contracts.md
- A  docs/editorial-visuals/providers/qualification-packet.json
- A  docs/editorial-visuals/providers/review-dispositions.md
- A  docs/editorial-visuals/providers/tdd-receipts.md
- A  docs/editorial-visuals/publication-action.md
- A  docs/editorial-visuals/reader-rehearsal.md
- A  docs/editorial-visuals/release-preflight.md
- A  docs/editorial-visuals/ui.md
- A  docs/editorial-visuals/workflow-contract.md
- A  docs/editorial-visuals/workflow-tdd-receipts.md
- A  scripts/export-local-visual-fixture.mjs
- A  scripts/import-visual-seed.mjs
- A  scripts/publish-visual-tickets.py
- A  scripts/visual-fixture-issuer.mjs
- A  scripts/visual-fixture-rehearsal.mjs
- A  scripts/visual-linked-fixture-rehearsal.mjs
- A  scripts/visual-provider-qualification-packet.py
- A  scripts/visual-provider-qualification-packet.test.py

### Branch

- feat/editorial-visual-generation

## 09/30/2026 09:50:56 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/visualFigures.test.ts
- M	convex/__tests__/visualPublication.test.ts
- M	convex/__tests__/visualPublishingIntegration.test.ts
- A	convex/__tests__/visualRollout.test.ts
- M	convex/_generated/api.d.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- M	convex/v2Storage.ts
- M	convex/visualFigures.ts
- M	convex/visualLinkedEvidence.ts
- M	convex/visualProfiles.ts
- M	convex/visualPublication.ts
- A	convex/visualRollout.ts
- M	convex/visualStorageAccess.ts
- M	convex/visualWorkflow.ts
- M	docs/editorial-visuals/PROGRESS.md
- M	docs/editorial-visuals/publication-action.md
- M	docs/editorial-visuals/release-preflight.md
- A	docs/editorial-visuals/rollout.md
- M	lib/publicationReview.ts
- M	tests/setup.ts

### Working Tree Snapshot

- M  convex/__tests__/visualFigures.test.ts
- M  convex/__tests__/visualPublication.test.ts
- M  convex/__tests__/visualPublishingIntegration.test.ts
- A  convex/__tests__/visualRollout.test.ts
- M  convex/_generated/api.d.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- M  convex/v2Storage.ts
- M  convex/visualFigures.ts
- M  convex/visualLinkedEvidence.ts
- M  convex/visualProfiles.ts
- M  convex/visualPublication.ts
- A  convex/visualRollout.ts
- M  convex/visualStorageAccess.ts
- M  convex/visualWorkflow.ts
- M  docs/editorial-visuals/PROGRESS.md
- M  docs/editorial-visuals/publication-action.md
- M  docs/editorial-visuals/release-preflight.md
- A  docs/editorial-visuals/rollout.md
- M  lib/publicationReview.ts
- M  tests/setup.ts

### Branch

- feat/editorial-visual-generation

## 09/30/2026 10:18:07 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	convex/__tests__/visualPublicationLifecycle.test.ts
- M	convex/publishing.ts
- M	docs/editorial-visuals/PROGRESS.md
- M	docs/editorial-visuals/publication-action.md
- M	docs/editorial-visuals/release-preflight.md
- M	docs/editorial-visuals/rollout.md

### Working Tree Snapshot

- A  convex/__tests__/visualPublicationLifecycle.test.ts
- M  convex/publishing.ts
- M  docs/editorial-visuals/PROGRESS.md
- M  docs/editorial-visuals/publication-action.md
- M  docs/editorial-visuals/release-preflight.md
- M  docs/editorial-visuals/rollout.md

### Branch

- feat/editorial-visual-generation

## 09/30/2026 11:01:38 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/visualFigures.test.ts
- M	convex/__tests__/visualPublicationLifecycle.test.ts
- M	convex/publishing.ts
- M	convex/visualFigures.ts
- M	convex/visualLinkedEvidence.ts
- M	convex/visualWorkflow.ts
- M	docs/editorial-visuals/PROGRESS.md
- M	docs/editorial-visuals/publication-action.md
- M	docs/editorial-visuals/release-preflight.md
- M	docs/editorial-visuals/rollout.md
- M	lib/publicationReview.ts

### Working Tree Snapshot

- M  convex/__tests__/visualFigures.test.ts
- M  convex/__tests__/visualPublicationLifecycle.test.ts
- M  convex/publishing.ts
- M  convex/visualFigures.ts
- M  convex/visualLinkedEvidence.ts
- M  convex/visualWorkflow.ts
- M  docs/editorial-visuals/PROGRESS.md
- M  docs/editorial-visuals/publication-action.md
- M  docs/editorial-visuals/release-preflight.md
- M  docs/editorial-visuals/rollout.md
- M  lib/publicationReview.ts

### Branch

- feat/editorial-visual-generation

## 09/30/2026 12:32:03 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/EditorialVisualPanel.tsx
- M	components/__tests__/EditorialVisualPanel.test.tsx
- A	convex/__tests__/visualProviderActions.test.ts
- M	convex/__tests__/visualPublication.test.ts
- A	convex/__tests__/visualTextActions.test.ts
- M	convex/_generated/api.d.ts
- M	convex/schema.ts
- A	convex/visualProviderActions.ts
- A	convex/visualProviderConfig.ts
- M	convex/visualPublication.ts
- A	convex/visualTextActions.ts
- A	convex/visualTextConfig.ts
- A	convex/visualTextTables.ts
- M	convex/visualWorkflow.ts
- M	convex/visualWorkflowTables.ts
- M	docs/editorial-visuals/PROGRESS.md
- M	docs/editorial-visuals/providers/contracts.md
- A	docs/editorial-visuals/providers/functional-first-packet.json
- A	docs/editorial-visuals/providers/gpt-image-1-functional-bound.md
- A	lib/__tests__/visualProviderRuntime.test.ts
- M	lib/__tests__/visualProviders.test.ts
- A	lib/__tests__/visualTextRuntime.test.ts
- M	lib/github.ts
- A	lib/visualProviderRuntime.ts
- M	lib/visualProviders.ts
- A	lib/visualTextRuntime.ts

### Working Tree Snapshot

- M  components/EditorialVisualPanel.tsx
- M  components/__tests__/EditorialVisualPanel.test.tsx
- A  convex/__tests__/visualProviderActions.test.ts
- M  convex/__tests__/visualPublication.test.ts
- A  convex/__tests__/visualTextActions.test.ts
- M  convex/_generated/api.d.ts
- M  convex/schema.ts
- A  convex/visualProviderActions.ts
- A  convex/visualProviderConfig.ts
- M  convex/visualPublication.ts
- A  convex/visualTextActions.ts
- A  convex/visualTextConfig.ts
- A  convex/visualTextTables.ts
- M  convex/visualWorkflow.ts
- M  convex/visualWorkflowTables.ts
- M  docs/editorial-visuals/PROGRESS.md
- M  docs/editorial-visuals/providers/contracts.md
- A  docs/editorial-visuals/providers/functional-first-packet.json
- A  docs/editorial-visuals/providers/gpt-image-1-functional-bound.md
- A  lib/__tests__/visualProviderRuntime.test.ts
- M  lib/__tests__/visualProviders.test.ts
- A  lib/__tests__/visualTextRuntime.test.ts
- M  lib/github.ts
- A  lib/visualProviderRuntime.ts
- M  lib/visualProviders.ts
- A  lib/visualTextRuntime.ts

### Branch

- feat/editorial-visual-generation

## 09/30/2026 14:42:29 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	convex/__tests__/articlePublicationVisual.test.ts
- M	convex/__tests__/visualProviderActions.test.ts
- M	convex/blogValidators.ts
- M	convex/visualProviderActions.ts
- M	docs/editorial-visuals/PROGRESS.md
- M	docs/editorial-visuals/providers/functional-first-packet.json
- M	lib/__tests__/articlePublication.test.ts
- M	lib/__tests__/github.test.ts
- M	lib/articlePublication.ts
- M	lib/github.ts

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  convex/__tests__/articlePublicationVisual.test.ts
- M  convex/__tests__/visualProviderActions.test.ts
- M  convex/blogValidators.ts
- M  convex/visualProviderActions.ts
- M  docs/editorial-visuals/PROGRESS.md
- M  docs/editorial-visuals/providers/functional-first-packet.json
- M  lib/__tests__/articlePublication.test.ts
- M  lib/__tests__/github.test.ts
- M  lib/articlePublication.ts
- M  lib/github.ts

### Branch

- feat/editorial-visual-generation
- Touched the main dashboard surfaces.

### Staged Changes

- A	app/__tests__/homeSeriesParams.test.tsx
- M	app/api/ops/validate-workflow/__tests__/route.test.ts
- M	app/api/ops/validate-workflow/route.ts
- M	app/api/publish/route.ts
- M	app/page.tsx
- M	components/ArticleDependencyPanel.tsx
- M	components/PersistedPublishingPanel.tsx
- M	components/QueuePlanningPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- A	components/__tests__/QueuePlanningPanel.test.tsx
- M	convex/__tests__/articleDependencies.test.ts
- M	convex/__tests__/bufferFoundations.test.ts
- A	convex/__tests__/legacyGithubSchedule.test.ts
- M	convex/__tests__/preparedImports.test.ts
- M	convex/__tests__/queuePlanning.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/articleDependencies.ts
- M	convex/articlePublication.ts
- M	convex/bufferAttempts.ts
- M	convex/bufferDelivery.ts
- M	convex/bufferDestinations.ts
- M	convex/bufferLive.ts
- M	convex/githubPrSync.ts
- M	convex/preparedImportActions.ts
- M	convex/preparedImports.ts
- M	convex/publishing.ts
- M	convex/queueDispatch.ts
- M	convex/queuePlanning.ts
- M	convex/queueRelease.ts
- M	convex/schema.ts
- M	docs/epic-97-progress.md
- A	docs/epic-97-review-followups.md
- M	docs/ops-runbook.md
- A	e2e/series-url-filters.spec.ts
- M	lib/__tests__/articlePublication.test.ts
- M	lib/__tests__/bufferContracts.test.ts
- M	lib/__tests__/deliverySummary.test.ts
- M	lib/__tests__/github.test.ts
- M	lib/__tests__/queueCapacity.test.ts
- M	lib/articleAvailability.ts
- M	lib/articleContracts.ts
- M	lib/articlePublication.ts
- M	lib/bufferContracts.ts
- M	lib/deliverySummary.ts
- M	lib/github.ts
- M	lib/providerAdapters.ts
- M	lib/queueCapacity.ts

### Working Tree Snapshot

- A  app/__tests__/homeSeriesParams.test.tsx
- M  app/api/ops/validate-workflow/__tests__/route.test.ts
- M  app/api/ops/validate-workflow/route.ts
- M  app/api/publish/route.ts
- M  app/page.tsx
- M  components/ArticleDependencyPanel.tsx
- M  components/PersistedPublishingPanel.tsx
- M  components/QueuePlanningPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- A  components/__tests__/QueuePlanningPanel.test.tsx
- M  convex/__tests__/articleDependencies.test.ts
- M  convex/__tests__/bufferFoundations.test.ts
- A  convex/__tests__/legacyGithubSchedule.test.ts
- M  convex/__tests__/preparedImports.test.ts
- M  convex/__tests__/queuePlanning.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/articleDependencies.ts
- M  convex/articlePublication.ts
- M  convex/bufferAttempts.ts
- M  convex/bufferDelivery.ts
- M  convex/bufferDestinations.ts
- M  convex/bufferLive.ts
- M  convex/githubPrSync.ts
- M  convex/preparedImportActions.ts
- M  convex/preparedImports.ts
- M  convex/publishing.ts
- M  convex/queueDispatch.ts
- M  convex/queuePlanning.ts
- M  convex/queueRelease.ts
- M  convex/schema.ts
- M  docs/epic-97-progress.md
- A  docs/epic-97-review-followups.md
- M  docs/ops-runbook.md
- A  e2e/series-url-filters.spec.ts
- M  lib/__tests__/articlePublication.test.ts
- M  lib/__tests__/bufferContracts.test.ts
- M  lib/__tests__/deliverySummary.test.ts
- M  lib/__tests__/github.test.ts
- M  lib/__tests__/queueCapacity.test.ts
- M  lib/articleAvailability.ts
- M  lib/articleContracts.ts
- M  lib/articlePublication.ts
- M  lib/bufferContracts.ts
- M  lib/deliverySummary.ts
- M  lib/github.ts
- M  lib/providerAdapters.ts
- M  lib/queueCapacity.ts

### Branch

- codex/epic-97-review-followups


## 09/30/2026 14:29:00 PDT

### Summary

Addressed the 18 initial comments on PR #133 before merge: confirmed cancellation permits planning dates without submission replay; recovered blog branches accept main advancing and reject renamed or unrelated files; stale calendar series hold their query with a visible selection message; failed connection refreshes preserve destination facts while disabling review. Retired ops authentication keeps bearer/header compatibility and directs operators to the composer. Added mocked regressions, isolated test setup, a shared browser transport and specific failure screenshots. Merge/deployment authority persists; live content activation still requires Jake's separate scoped review.


### Staged Changes

- Epic #97 review follow-ups in PR #133; see the code/test disposition table for the complete change set.

### Working Tree Snapshot

- Recorded before the follow-up commit. Verify current Git state separately; the listed PR changes are committed work.

### Branch

- codex/epic-97-review-followups

## 09/30/2026 15:09:55 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/articlePublicationVisual.test.ts
- M	convex/__tests__/visualTextActions.test.ts
- M	convex/visualTextActions.ts
- M	convex/visualTextConfig.ts
- M	convex/visualTextTables.ts
- M	convex/visualWorkflow.ts
- M	docs/editorial-visuals/PROGRESS.md
- A	docs/editorial-visuals/pixel-reflection.md
- M	docs/editorial-visuals/reader-rehearsal.md
- M	lib/__tests__/visualTextRuntime.test.ts
- M	lib/visualTextRuntime.ts
- M	scripts/export-local-visual-fixture.mjs

### Working Tree Snapshot

- M  convex/__tests__/articlePublicationVisual.test.ts
- M  convex/__tests__/visualTextActions.test.ts
- M  convex/visualTextActions.ts
- M  convex/visualTextConfig.ts
- M  convex/visualTextTables.ts
- M  convex/visualWorkflow.ts
- M  docs/editorial-visuals/PROGRESS.md
- A  docs/editorial-visuals/pixel-reflection.md
- M  docs/editorial-visuals/reader-rehearsal.md
- M  lib/__tests__/visualTextRuntime.test.ts
- M  lib/visualTextRuntime.ts
- M  scripts/export-local-visual-fixture.mjs

### Branch

- codex/approved-image-reflection

## 09/30/2026 15:31:11 PDT

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/editorial-visuals/PROGRESS.md
- M	lib/__tests__/github.test.ts
- M	lib/github.ts

### Working Tree Snapshot

- M  docs/editorial-visuals/PROGRESS.md
- M  lib/__tests__/github.test.ts
- M  lib/github.ts

### Branch

- codex/approved-image-reflection


## 2026-10-01 02:34 UTC — Editorial visual repair checkpoint

- Bind native publication records to current approval and prepared hero bytes; reject malformed retained hashes before verification. Preserve exact complete figure source-note paragraphs.
- Use HTML5 source locations with conservative unsupported-declaration holds; retain Unicode scene distinctions and exact linked CSV provenance. Bind composer review state to its target post and current source head.
- Reconcile per-attempt budget overruns across acknowledgement epochs, stop oversized streams, validate native reference bytes and hold ambiguous legacy text-route history before dispatch.
- Preserve human tracker edits, constrain fictional reader tables and run offline image tooling guards in CI. Replace one corrupt rollout test fixture with a real PNG without weakening native validation.
- Backend and UI scoped reviews are approved; final publication/figure review, exact final CI and served qualification remain pending. Provider spending, merge, deployment and real content publication remain zero.

## September 30, 2026 — Article activation readiness fixes

Vercel Production receipts with a false GitHub production flag now require non-transient vercel[bot] deployment and matching status identity. Latest unrecognized Production receipts remain held; exact merge ancestry, source/hero hashes and rendered copy checks are preserved. DNS-pinned HTTPS supports scalar and all-address Node lookup callbacks without a second DNS resolution. Shared library changes now trigger production Convex deployment in CI.

Validation: 55 focused tests, full unit suite with coverage, lint, typecheck, Next.js build and native Convex dry-run passed. Release approval and live provider qualification are separate from these checks. Deployment detection excludes shared-library unit tests; Vercel negative regressions assert the exact failed qualification gate.

Legacy hero compatibility: accept only the exact dated or undated directory derived from the bound article slug; preserve source, hash and inline placement checks. All fifteen live articles passed the complete candidate read-only verifier against website Production `8030650`.

## 11/14/2026 06:44:47 UTC

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	lib/__tests__/verificationRunner.test.ts
- M	lib/verificationRunner.ts
- M	scripts/verify-feature.ts

### Working Tree Snapshot

-  M convex/_generated/api.d.ts
- M  lib/__tests__/verificationRunner.test.ts
- M  lib/verificationRunner.ts
- M  scripts/verify-feature.ts
- ?? bun.lock

### Branch

- verify/main-live-proof

## 11/14/2026 07:04:17 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	lib/__tests__/visualFigures.test.ts
- M	tests/setup.ts

### Working Tree Snapshot

- M  lib/__tests__/visualFigures.test.ts
- M  tests/setup.ts
- ?? bun.lock
- ?? docs/verification/campaigns/2026-11-14.md

### Branch

- verify/main-live-proof

## 11/14/2026 07:56:41 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	docs/verification/reports/2026-11-14-aeo-live-proof.md

### Working Tree Snapshot

-  M convex/_generated/api.d.ts
-  M convex/_generated/server.d.ts
-  M convex/_generated/server.js
- A  docs/verification/reports/2026-11-14-aeo-live-proof.md
- ?? .env.aeo-proof

### Branch

- verify/aeo-live-proof

## 11/14/2026 08:09:38 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/verification/reports/2026-11-14-aeo-live-proof.md
- A	docs/verification/reports/evidence/aeo-live-proof/driver-crawl.mts
- A	docs/verification/reports/evidence/aeo-live-proof/driver-query.mts
- A	docs/verification/reports/evidence/aeo-live-proof/driver-runs.mts
- A	docs/verification/reports/evidence/aeo-live-proof/tc-1-home-signed-in.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-2-aeo-connect-connected.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-3-aeo-review-pinned.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-4-competitors-review-queue.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-5-competitors-after-review.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-6-competitors-reject-recorded.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-7-gaps.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-7-intel.png
- A	docs/verification/reports/evidence/aeo-live-proof/tc-7-plan.png

### Working Tree Snapshot

-  M convex/_generated/api.d.ts
-  M convex/_generated/server.d.ts
-  M convex/_generated/server.js
- M  docs/verification/reports/2026-11-14-aeo-live-proof.md
- A  docs/verification/reports/evidence/aeo-live-proof/driver-crawl.mts
- A  docs/verification/reports/evidence/aeo-live-proof/driver-query.mts
- A  docs/verification/reports/evidence/aeo-live-proof/driver-runs.mts
- A  docs/verification/reports/evidence/aeo-live-proof/tc-1-home-signed-in.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-2-aeo-connect-connected.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-3-aeo-review-pinned.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-4-competitors-review-queue.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-5-competitors-after-review.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-6-competitors-reject-recorded.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-7-gaps.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-7-intel.png
- A  docs/verification/reports/evidence/aeo-live-proof/tc-7-plan.png
- ?? .env.aeo-proof

### Branch

- verify/aeo-live-proof

## 11/14/2026 08:13:19 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/verification/reports/evidence/aeo-live-proof/driver-crawl.mts
- M	docs/verification/reports/evidence/aeo-live-proof/driver-query.mts
- M	docs/verification/reports/evidence/aeo-live-proof/driver-runs.mts

### Working Tree Snapshot

-  M convex/_generated/api.d.ts
-  M convex/_generated/server.d.ts
-  M convex/_generated/server.js
- M  docs/verification/reports/evidence/aeo-live-proof/driver-crawl.mts
- M  docs/verification/reports/evidence/aeo-live-proof/driver-query.mts
- M  docs/verification/reports/evidence/aeo-live-proof/driver-runs.mts
- ?? .env.aeo-proof

### Branch

- verify/aeo-live-proof

## 11/14/2026 10:24:15 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M	docs/verification/campaigns/2026-11-14.md
- M	docs/verification/image-generation/2026-11-14.md
- M	docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- M	docs/verification/smoke/2026-11-14.md

### Working Tree Snapshot

- M  docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M  docs/verification/campaigns/2026-11-14.md
- M  docs/verification/image-generation/2026-11-14.md
- M  docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- M  docs/verification/smoke/2026-11-14.md

### Branch

- verify/main-live-proof

## 11/14/2026 10:39:23 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/verification/campaigns/2026-11-14.md

### Working Tree Snapshot

- M  docs/verification/campaigns/2026-11-14.md

### Branch

- verify/main-live-proof

## 11/14/2026 12:25:14 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/_generated/api.d.ts
- M	docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M	docs/verification/campaigns/2026-11-14.json
- M	docs/verification/campaigns/2026-11-14.md
- M	docs/verification/campaigns/latest.json
- M	docs/verification/image-generation/2026-11-14.json
- M	docs/verification/image-generation/2026-11-14.md
- M	docs/verification/image-generation/latest.json
- M	docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- M	docs/verification/smoke/2026-11-14.json
- M	docs/verification/smoke/2026-11-14.md
- M	docs/verification/smoke/latest.json
- M	scripts/qualify-visual-routes.mjs

### Working Tree Snapshot

- M  convex/_generated/api.d.ts
- M  docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M  docs/verification/campaigns/2026-11-14.json
- M  docs/verification/campaigns/2026-11-14.md
- M  docs/verification/campaigns/latest.json
- M  docs/verification/image-generation/2026-11-14.json
- M  docs/verification/image-generation/2026-11-14.md
- M  docs/verification/image-generation/latest.json
- M  docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- M  docs/verification/smoke/2026-11-14.json
- M  docs/verification/smoke/2026-11-14.md
- M  docs/verification/smoke/latest.json
- M  scripts/qualify-visual-routes.mjs

### Branch

- verify/main-live-proof

## 11/14/2026 12:47:04 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M	docs/verification/image-generation/2026-11-14.json
- M	docs/verification/image-generation/2026-11-14.md
- M	docs/verification/image-generation/latest.json
- M	docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- A	docs/verification/reports/2026-11-14-main-live-proof.md
- A	docs/verification/reports/evidence/main-live-proof/tc-2-generation-result.png
- A	docs/verification/reports/evidence/main-live-proof/tc-3-series-batch-review.png

### Working Tree Snapshot

- M  docs/editorial-visuals/providers/qualification-runs/2026-11-14-live.md
- M  docs/verification/image-generation/2026-11-14.json
- M  docs/verification/image-generation/2026-11-14.md
- M  docs/verification/image-generation/latest.json
- M  docs/verification/receipts/2026-11-14-openai-image-editorial-visuals-functional-route-qualification-live-receipt.md
- A  docs/verification/reports/2026-11-14-main-live-proof.md
- A  docs/verification/reports/evidence/main-live-proof/tc-2-generation-result.png
- A  docs/verification/reports/evidence/main-live-proof/tc-3-series-batch-review.png

### Branch

- verify/main-live-proof

## 11/14/2026 13:22:04 UTC

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/verification/reports/2026-11-14-main-live-proof.md
- A	docs/verification/reports/evidence/main-live-proof/tc-1-campaign-flow-recap.webm
- A	docs/verification/reports/evidence/main-live-proof/tc-1-campaign-session.png
- A	docs/verification/reports/evidence/main-live-proof/tc-1-campaigns-freshproof.png
- A	docs/verification/reports/evidence/main-live-proof/tc-2-composer-visuals-recap.png
- A	docs/verification/reports/evidence/main-live-proof/tc-3-series-batch-review-recap.png

### Working Tree Snapshot

- M  docs/verification/reports/2026-11-14-main-live-proof.md
- A  docs/verification/reports/evidence/main-live-proof/tc-1-campaign-flow-recap.webm
- A  docs/verification/reports/evidence/main-live-proof/tc-1-campaign-session.png
- A  docs/verification/reports/evidence/main-live-proof/tc-1-campaigns-freshproof.png
- A  docs/verification/reports/evidence/main-live-proof/tc-2-composer-visuals-recap.png
- A  docs/verification/reports/evidence/main-live-proof/tc-3-series-batch-review-recap.png

### Branch

- verify/main-live-proof

## 12/17/2026 15:08:07 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	plans/2026-12-17-publishing-ux-overhaul.md
- A	plans/issues/publishing-ux/197.md
- A	plans/issues/publishing-ux/198.md
- A	plans/issues/publishing-ux/README.md
- A	plans/issues/publishing-ux/UX-01.md
- A	plans/issues/publishing-ux/UX-02.md
- A	plans/issues/publishing-ux/UX-06.md
- A	plans/issues/publishing-ux/UX-07a.md
- A	plans/issues/publishing-ux/UX-07b.md
- A	plans/issues/publishing-ux/UX-14.md
- A	plans/issues/publishing-ux/UX-17a.md
- A	plans/issues/publishing-ux/UX-18a.md
- A	plans/issues/publishing-ux/UX-18b.md
- A	plans/issues/publishing-ux/UX-19a.md
- A	plans/issues/publishing-ux/UX-19b.md
- A	plans/issues/publishing-ux/UX-19c.md
- A	plans/issues/publishing-ux/UX-34a.md
- A	plans/issues/publishing-ux/UX-35a.md
- A	plans/issues/publishing-ux/UX-35b.md
- A	plans/issues/publishing-ux/UX-35d.md
- A	plans/issues/publishing-ux/UX-36a.md
- A	plans/issues/publishing-ux/UX-36b.md
- A	plans/issues/publishing-ux/UX-36c.md
- A	plans/issues/publishing-ux/UX-37a.md
- A	plans/issues/publishing-ux/UX-37b.md
- A	plans/issues/publishing-ux/UX-38.md
- A	plans/issues/publishing-ux/UX-39a.md
- A	plans/issues/publishing-ux/UX-40.md
- A	plans/issues/publishing-ux/UX-42a.md
- A	plans/issues/publishing-ux/UX-42b.md
- A	plans/issues/publishing-ux/UX-43.md
- A	plans/issues/publishing-ux/UX-44.md
- A	plans/issues/publishing-ux/UX-45.md
- A	plans/issues/publishing-ux/UX-60.md
- A	plans/issues/publishing-ux/UX-61.md
- A	plans/issues/publishing-ux/UX-62a.md
- A	plans/issues/publishing-ux/UX-65.md
- A	plans/issues/publishing-ux/UX-67.md
- A	plans/issues/publishing-ux/UX-68.md
- A	plans/issues/publishing-ux/UX-69.md
- A	prototypes/70-publishing-ux/README.md
- A	prototypes/70-publishing-ux/index.html
- A	prototypes/70-publishing-ux/screenshots/01-calendar.png
- A	prototypes/70-publishing-ux/screenshots/02-editor.png
- A	prototypes/70-publishing-ux/screenshots/03-review.png
- A	prototypes/70-publishing-ux/screenshots/04-blocked.png
- A	prototypes/70-publishing-ux/screenshots/05-series.png
- A	prototypes/70-publishing-ux/screenshots/06-source.png
- A	prototypes/70-publishing-ux/screenshots/07-outline.png
- A	prototypes/70-publishing-ux/screenshots/08-drafts.png
- A	prototypes/70-publishing-ux/screenshots/09-schedule.png
- A	prototypes/70-publishing-ux/screenshots/10-detail.png
- A	prototypes/70-publishing-ux/screenshots/11-connections.png
- A	prototypes/70-publishing-ux/screenshots/12-manual.png

### Working Tree Snapshot

- A  plans/2026-12-17-publishing-ux-overhaul.md
- A  plans/issues/publishing-ux/197.md
- A  plans/issues/publishing-ux/198.md
- A  plans/issues/publishing-ux/README.md
- A  plans/issues/publishing-ux/UX-01.md
- A  plans/issues/publishing-ux/UX-02.md
- A  plans/issues/publishing-ux/UX-06.md
- A  plans/issues/publishing-ux/UX-07a.md
- A  plans/issues/publishing-ux/UX-07b.md
- A  plans/issues/publishing-ux/UX-14.md
- A  plans/issues/publishing-ux/UX-17a.md
- A  plans/issues/publishing-ux/UX-18a.md
- A  plans/issues/publishing-ux/UX-18b.md
- A  plans/issues/publishing-ux/UX-19a.md
- A  plans/issues/publishing-ux/UX-19b.md
- A  plans/issues/publishing-ux/UX-19c.md
- A  plans/issues/publishing-ux/UX-34a.md
- A  plans/issues/publishing-ux/UX-35a.md
- A  plans/issues/publishing-ux/UX-35b.md
- A  plans/issues/publishing-ux/UX-35d.md
- A  plans/issues/publishing-ux/UX-36a.md
- A  plans/issues/publishing-ux/UX-36b.md
- A  plans/issues/publishing-ux/UX-36c.md
- A  plans/issues/publishing-ux/UX-37a.md
- A  plans/issues/publishing-ux/UX-37b.md
- A  plans/issues/publishing-ux/UX-38.md
- A  plans/issues/publishing-ux/UX-39a.md
- A  plans/issues/publishing-ux/UX-40.md
- A  plans/issues/publishing-ux/UX-42a.md
- A  plans/issues/publishing-ux/UX-42b.md
- A  plans/issues/publishing-ux/UX-43.md
- A  plans/issues/publishing-ux/UX-44.md
- A  plans/issues/publishing-ux/UX-45.md
- A  plans/issues/publishing-ux/UX-60.md
- A  plans/issues/publishing-ux/UX-61.md
- A  plans/issues/publishing-ux/UX-62a.md
- A  plans/issues/publishing-ux/UX-65.md
- A  plans/issues/publishing-ux/UX-67.md
- A  plans/issues/publishing-ux/UX-68.md
- A  plans/issues/publishing-ux/UX-69.md
- A  prototypes/70-publishing-ux/README.md
- A  prototypes/70-publishing-ux/index.html
- A  prototypes/70-publishing-ux/screenshots/01-calendar.png
- A  prototypes/70-publishing-ux/screenshots/02-editor.png
- A  prototypes/70-publishing-ux/screenshots/03-review.png
- A  prototypes/70-publishing-ux/screenshots/04-blocked.png
- A  prototypes/70-publishing-ux/screenshots/05-series.png
- A  prototypes/70-publishing-ux/screenshots/06-source.png
- A  prototypes/70-publishing-ux/screenshots/07-outline.png
- A  prototypes/70-publishing-ux/screenshots/08-drafts.png
- A  prototypes/70-publishing-ux/screenshots/09-schedule.png
- A  prototypes/70-publishing-ux/screenshots/10-detail.png
- A  prototypes/70-publishing-ux/screenshots/11-connections.png
- A  prototypes/70-publishing-ux/screenshots/12-manual.png

### Branch

- plan/publishing-ux-overhaul

## 12/18/2026 11:49:38 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/WritingFindings.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	lib/humanizer/__tests__/patterns.test.ts
- M	lib/humanizer/patterns.ts

### Working Tree Snapshot

- M  components/WritingFindings.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  lib/humanizer/__tests__/patterns.test.ts
- M  lib/humanizer/patterns.ts

### Branch

- codex/humanizer-pass

## 12/18/2026 13:08:31 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/WritingFindings.tsx
- A	lib/humanizer/__tests__/corvoOverlay.test.ts
- M	lib/humanizer/__tests__/patterns.test.ts
- M	lib/humanizer/brandRules.ts
- M	lib/humanizer/guard.ts
- M	lib/humanizer/patterns.ts
- M	lib/humanizer/revision.ts
- M	lib/humanizer/rule.ts

### Working Tree Snapshot

- M  components/WritingFindings.tsx
- A  lib/humanizer/__tests__/corvoOverlay.test.ts
- M  lib/humanizer/__tests__/patterns.test.ts
- M  lib/humanizer/brandRules.ts
- M  lib/humanizer/guard.ts
- M  lib/humanizer/patterns.ts
- M  lib/humanizer/revision.ts
- M  lib/humanizer/rule.ts

### Branch

- codex/corvo-voice-overlay

## 12/18/2026 13:40:10 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	lib/humanizer/__tests__/invisible.test.ts
- M	lib/humanizer/__tests__/signals.test.ts
- M	lib/humanizer/invisible.ts
- M	lib/humanizer/patterns.ts
- M	lib/humanizer/signals.ts

### Working Tree Snapshot

- M  lib/humanizer/__tests__/invisible.test.ts
- M  lib/humanizer/__tests__/signals.test.ts
- M  lib/humanizer/invisible.ts
- M  lib/humanizer/patterns.ts
- M  lib/humanizer/signals.ts

### Branch

- codex/humanizer-li-port

## 12/23/2026 15:50:20 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/e2e-authenticated-sessions.md
- M	e2e/global-setup.ts
- M	package.json
- M	playwright.config.ts
- A	scripts/__tests__/e2e-bypass.test.ts
- A	scripts/e2e-bypass.mjs

### Working Tree Snapshot

- M  docs/e2e-authenticated-sessions.md
- M  e2e/global-setup.ts
- M  package.json
- M  playwright.config.ts
- A  scripts/__tests__/e2e-bypass.test.ts
- A  scripts/e2e-bypass.mjs

### Branch

- fix/e2e-cloud-bypass

## 12/23/2026 16:01:59 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/seriesDrafting.test.ts
- M	lib/humanizer/__tests__/corvoOverlay.test.ts
- M	lib/humanizer/patterns.ts
- M	lib/humanizer/upstream.json

### Working Tree Snapshot

- M  convex/__tests__/seriesDrafting.test.ts
- M  lib/humanizer/__tests__/corvoOverlay.test.ts
- M  lib/humanizer/patterns.ts
- M  lib/humanizer/upstream.json

### Branch

- codex/humanizer-upstream-5-0-2

## 12/23/2026 16:47:05 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/seriesDrafting.test.ts
- M	convex/seriesArchive.ts

### Working Tree Snapshot

- M  convex/__tests__/seriesDrafting.test.ts
- M  convex/seriesArchive.ts

### Branch

- codex/series-archive

## 12/23/2026 15:39:35 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/postMedia.test.ts
- M	convex/_generated/api.d.ts
- A	convex/http.ts
- M	convex/ownedPost.ts
- M	convex/postMedia.ts
- M	convex/postMediaActions.ts
- M	convex/postMediaOwnership.ts
- M	convex/postSave.ts
- M	convex/schema.ts
- M	convex/v2Storage.ts
- M	convex/visualStorageAccess.ts
- M	docs/post-media-storage.md
- A	lib/uploadPostMedia.test.ts
- A	lib/uploadPostMedia.ts
- A	scripts/measure-post-image.ts

### Working Tree Snapshot

- M  convex/__tests__/postMedia.test.ts
- M  convex/_generated/api.d.ts
- A  convex/http.ts
- M  convex/ownedPost.ts
- M  convex/postMedia.ts
- M  convex/postMediaActions.ts
- M  convex/postMediaOwnership.ts
- M  convex/postSave.ts
- M  convex/schema.ts
- M  convex/v2Storage.ts
- M  convex/visualStorageAccess.ts
- M  docs/post-media-storage.md
- A  lib/uploadPostMedia.test.ts
- A  lib/uploadPostMedia.ts
- A  scripts/measure-post-image.ts

### Branch

- feat/linkedin-media-storage

## 12/23/2026 16:16:06 PST

### Summary

- Updated repository documentation and handoff records.
- Touched auth or environment wiring.

### Staged Changes

- M	components/ConvexClientProvider.tsx
- M	components/publishing/PostComposer.tsx
- M	components/publishing/PostMediaEditor.tsx
- M	components/publishing/__tests__/PostMediaEditor.test.tsx
- M	components/publishing/__tests__/composerMediaQueue.test.tsx
- M	components/publishing/__tests__/mediaSaveChain.test.tsx
- M	components/publishing/usePublishingActions.ts
- M	docs/verification/reports/evidence/lm-02/failed-upload-390.png
- M	docs/verification/reports/evidence/lm-02/schedule-review-390.png
- M	docs/verification/reports/lm-02.md
- M	e2e/test-support/fixtures/scheduleReview.fixture.ts
- M	e2e/test-support/mockConvexSync.ts

### Working Tree Snapshot

- M  components/ConvexClientProvider.tsx
- M  components/publishing/PostComposer.tsx
- M  components/publishing/PostMediaEditor.tsx
- M  components/publishing/__tests__/PostMediaEditor.test.tsx
- M  components/publishing/__tests__/composerMediaQueue.test.tsx
- M  components/publishing/__tests__/mediaSaveChain.test.tsx
- M  components/publishing/usePublishingActions.ts
- M  docs/verification/reports/evidence/lm-02/failed-upload-390.png
- M  docs/verification/reports/evidence/lm-02/schedule-review-390.png
- M  docs/verification/reports/lm-02.md
- M  e2e/test-support/fixtures/scheduleReview.fixture.ts
- M  e2e/test-support/mockConvexSync.ts

### Branch

- feat/linkedin-media-editor

## 12/23/2026 16:50:46 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	components/__tests__/__snapshots__/PersistedPublishingPanel.structure.test.tsx.snap
- M	components/publishing/PostMediaEditor.tsx
- M	components/publishing/__tests__/PostMediaEditor.test.tsx
- M	convex/__tests__/postMedia.test.ts
- M	convex/postMedia.ts
- M	docs/post-media-storage.md
- M	docs/verification/reports/evidence/lm-02/failed-upload-1360.png
- M	docs/verification/reports/evidence/lm-02/failed-upload-390.png
- M	docs/verification/reports/lm-02.md
- M	e2e/test-support/fixtures/scheduleReview.fixture.ts
- M	lib/uploadPostMedia.test.ts
- M	lib/uploadPostMedia.ts

### Working Tree Snapshot

- M  components/__tests__/__snapshots__/PersistedPublishingPanel.structure.test.tsx.snap
- M  components/publishing/PostMediaEditor.tsx
- M  components/publishing/__tests__/PostMediaEditor.test.tsx
- M  convex/__tests__/postMedia.test.ts
- M  convex/postMedia.ts
- M  docs/post-media-storage.md
- M  docs/verification/reports/evidence/lm-02/failed-upload-1360.png
- M  docs/verification/reports/evidence/lm-02/failed-upload-390.png
- M  docs/verification/reports/lm-02.md
- M  e2e/test-support/fixtures/scheduleReview.fixture.ts
- M  lib/uploadPostMedia.test.ts
- M  lib/uploadPostMedia.ts

### Branch

- feat/linkedin-media-editor

## 12/23/2026 17:02:01 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	.github/workflows/feature-verification.yml
- M	.github/workflows/test.yml
- M	scripts/__tests__/e2e-bypass.test.ts
- M	scripts/e2e-bypass.mjs

### Working Tree Snapshot

- M  .github/workflows/feature-verification.yml
- M  .github/workflows/test.yml
- M  scripts/__tests__/e2e-bypass.test.ts
- M  scripts/e2e-bypass.mjs

### Branch

- feat/linkedin-media-editor

## 12/24/2026 00:36:07 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- A	convex/__tests__/linkedInHistory.test.ts
- M	convex/_generated/api.d.ts
- A	convex/bufferContext.ts
- M	convex/bufferLive.ts
- M	convex/crons.ts
- A	convex/linkedInHistory.ts
- A	convex/linkedInHistoryTables.ts
- A	convex/linkedInImport.ts
- M	convex/schema.ts
- A	docs/linkedin-history.md
- A	lib/__tests__/bufferHistory.test.ts
- A	lib/__tests__/linkedInLinks.test.ts
- A	lib/historyChannels.ts
- A	lib/linkedInLinks.ts
- A	lib/readBufferHistory.ts
- A	plans/2026-12-24-queue-keep-the-feed-full.md

### Working Tree Snapshot

- A  convex/__tests__/linkedInHistory.test.ts
- M  convex/_generated/api.d.ts
- A  convex/bufferContext.ts
- M  convex/bufferLive.ts
- M  convex/crons.ts
- A  convex/linkedInHistory.ts
- A  convex/linkedInHistoryTables.ts
- A  convex/linkedInImport.ts
- M  convex/schema.ts
- A  docs/linkedin-history.md
- A  lib/__tests__/bufferHistory.test.ts
- A  lib/__tests__/linkedInLinks.test.ts
- A  lib/historyChannels.ts
- A  lib/linkedInLinks.ts
- A  lib/readBufferHistory.ts
- A  plans/2026-12-24-queue-keep-the-feed-full.md
- ?? lib/feed/

### Branch

- feat/linkedin-history

## 12/24/2026 00:42:00 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/linkedInHistory.test.ts
- M	convex/bufferDelivery.ts
- M	convex/bufferLive.ts
- M	convex/linkedInHistory.ts
- M	convex/linkedInHistoryTables.ts
- M	convex/linkedInImport.ts
- M	convex/schema.ts
- M	docs/linkedin-history.md
- M	lib/__tests__/bufferHistory.test.ts
- M	lib/__tests__/linkedInLinks.test.ts
- M	lib/bufferContracts.ts
- M	lib/linkedInLinks.ts
- A	lib/linkedInShortLink.ts
- M	lib/providerAdapters.ts
- M	lib/readBufferHistory.ts

### Working Tree Snapshot

- M  convex/__tests__/linkedInHistory.test.ts
- M  convex/bufferDelivery.ts
- M  convex/bufferLive.ts
- M  convex/linkedInHistory.ts
- M  convex/linkedInHistoryTables.ts
- M  convex/linkedInImport.ts
- M  convex/schema.ts
- M  docs/linkedin-history.md
- M  lib/__tests__/bufferHistory.test.ts
- M  lib/__tests__/linkedInLinks.test.ts
- M  lib/bufferContracts.ts
- M  lib/linkedInLinks.ts
- A  lib/linkedInShortLink.ts
- M  lib/providerAdapters.ts
- M  lib/readBufferHistory.ts
- ?? lib/feed/

### Branch

- feat/linkedin-history

## 12/24/2026 00:47:18 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/linkedInHistory.test.ts
- M	convex/bufferDelivery.ts
- M	convex/linkedInHistory.ts
- M	convex/linkedInImport.ts
- M	docs/linkedin-history.md
- M	lib/bufferContracts.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/linkedInHistory.test.ts
- M  convex/bufferDelivery.ts
- M  convex/linkedInHistory.ts
- M  convex/linkedInImport.ts
- M  docs/linkedin-history.md
- M  lib/bufferContracts.ts
- M  lib/providerAdapters.ts
- ?? lib/feed/

### Branch

- feat/linkedin-history

## 12/24/2026 00:52:13 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	convex/__tests__/linkedInHistory.test.ts
- M	convex/linkedInHistory.ts
- M	convex/linkedInImport.ts
- M	docs/linkedin-history.md
- M	lib/bufferContracts.ts

### Working Tree Snapshot

- M  convex/__tests__/linkedInHistory.test.ts
- M  convex/linkedInHistory.ts
- M  convex/linkedInImport.ts
- M  docs/linkedin-history.md
- M  lib/bufferContracts.ts
- ?? lib/feed/

### Branch

- feat/linkedin-history

## 12/24/2026 00:55:50 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/linkedInHistory.test.ts
- M	convex/bufferDelivery.ts
- M	convex/linkedInImport.ts

### Working Tree Snapshot

- M  convex/__tests__/linkedInHistory.test.ts
- M  convex/bufferDelivery.ts
- M  convex/linkedInImport.ts

### Branch

- feat/linkedin-history

## 12/24/2026 01:03:21 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	convex/__tests__/feed.test.ts
- M	convex/_generated/api.d.ts
- A	convex/feed.ts
- A	convex/feedModel.ts
- A	convex/feedTables.ts
- M	convex/postDispatchEvidence.ts
- A	convex/publicationHold.ts
- M	convex/publishReadiness.ts
- M	convex/publishing.ts
- M	convex/schema.ts
- A	lib/feed/__tests__/classify.test.ts
- A	lib/feed/__tests__/schedule.test.ts
- A	lib/feed/__tests__/suggest.test.ts
- A	lib/feed/alreadyPosted.ts
- A	lib/feed/answer.ts
- A	lib/feed/classify.ts
- A	lib/feed/schedule.ts
- A	lib/feed/suggest.ts

### Working Tree Snapshot

- A  convex/__tests__/feed.test.ts
- M  convex/_generated/api.d.ts
- A  convex/feed.ts
- A  convex/feedModel.ts
- A  convex/feedTables.ts
- M  convex/postDispatchEvidence.ts
- A  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  lib/feed/__tests__/classify.test.ts
- A  lib/feed/__tests__/schedule.test.ts
- A  lib/feed/__tests__/suggest.test.ts
- A  lib/feed/alreadyPosted.ts
- A  lib/feed/answer.ts
- A  lib/feed/classify.ts
- A  lib/feed/schedule.ts
- A  lib/feed/suggest.ts

### Branch

- feat/queue-feed

## 12/24/2026 01:19:14 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/calendarView.test.ts
- A	components/feed/AlreadyPosted.tsx
- A	components/feed/__tests__/AlreadyPosted.test.tsx
- M	components/publishing/PostDetail.tsx
- M	components/publishing/PublishingCalendar.tsx
- M	components/publishing/ScheduleReview.tsx
- M	components/publishing/calendarItem.ts
- M	components/publishing/calendarView.ts
- M	components/publishing/useCalendarState.ts
- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/bufferAttempts.ts
- M	convex/bufferLive.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedTables.ts
- M	convex/linkedInHistory.ts
- M	convex/publicationHold.ts
- M	convex/publishReadiness.ts
- M	convex/publishing.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/__tests__/suggest.test.ts
- M	lib/feed/answer.ts
- M	lib/feed/classify.ts
- A	lib/feed/refusal.ts
- M	lib/feed/schedule.ts
- M	lib/feed/suggest.ts
- A	lib/feed/words.ts

### Working Tree Snapshot

- M  components/__tests__/calendarView.test.ts
- A  components/feed/AlreadyPosted.tsx
- A  components/feed/__tests__/AlreadyPosted.test.tsx
- M  components/publishing/PostDetail.tsx
- M  components/publishing/PublishingCalendar.tsx
- M  components/publishing/ScheduleReview.tsx
- M  components/publishing/calendarItem.ts
- M  components/publishing/calendarView.ts
- M  components/publishing/useCalendarState.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/bufferAttempts.ts
- M  convex/bufferLive.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/linkedInHistory.ts
- M  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- M  lib/feed/answer.ts
- M  lib/feed/classify.ts
- A  lib/feed/refusal.ts
- M  lib/feed/schedule.ts
- M  lib/feed/suggest.ts
- A  lib/feed/words.ts
- ?? components/feed/FeedAnswer.tsx
- ?? components/feed/FeedWeeks.tsx
- ?? components/feed/FillPanel.tsx
- ?? components/feed/types.ts

### Branch

- feat/queue-feed

## 12/24/2026 01:36:44 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/SeriesReviewPanel.tsx
- M	components/SeriesWorkspace.tsx
- M	components/__tests__/calendarView.test.ts
- M	components/feed/AlreadyPosted.tsx
- M	components/feed/__tests__/AlreadyPosted.test.tsx
- M	components/publishing/PostDetail.tsx
- M	components/publishing/ScheduleReview.tsx
- M	components/publishing/calendarItem.ts
- M	components/publishing/calendarView.ts
- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/_generated/api.d.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedTables.ts
- M	convex/linkedInHistory.ts
- A	convex/markedByHand.ts
- M	convex/publicationHold.ts
- M	convex/publishing.ts
- M	convex/queuePlanning.ts
- M	convex/series.ts
- M	convex/seriesReview.ts
- M	lib/__tests__/linkedInLinks.test.ts
- M	lib/deliverySummary.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/answer.ts
- M	lib/feed/words.ts
- M	lib/linkedInLinks.ts

### Working Tree Snapshot

- M  components/SeriesReviewPanel.tsx
- M  components/SeriesWorkspace.tsx
- M  components/__tests__/calendarView.test.ts
- M  components/feed/AlreadyPosted.tsx
- M  components/feed/__tests__/AlreadyPosted.test.tsx
- M  components/publishing/PostDetail.tsx
- M  components/publishing/ScheduleReview.tsx
- M  components/publishing/calendarItem.ts
- M  components/publishing/calendarView.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/_generated/api.d.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/linkedInHistory.ts
- A  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/publishing.ts
- M  convex/queuePlanning.ts
- M  convex/series.ts
- M  convex/seriesReview.ts
- M  lib/__tests__/linkedInLinks.test.ts
- M  lib/deliverySummary.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/answer.ts
- M  lib/feed/words.ts
- M  lib/linkedInLinks.ts

### Branch

- feat/queue-feed

## 12/24/2026 01:56:29 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/SeriesWorkspace.tsx
- M	components/__tests__/SeriesWorkspace.test.tsx
- M	components/feed/AlreadyPosted.tsx
- M	components/feed/__tests__/AlreadyPosted.test.tsx
- M	convex/__tests__/bufferText.test.ts
- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedTables.ts
- M	convex/linkedInHistory.ts
- M	convex/markedByHand.ts
- M	convex/publicationHold.ts
- M	convex/publishReadiness.ts
- M	convex/schema.ts
- M	convex/seriesReview.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/alreadyPosted.ts
- M	lib/feed/answer.ts
- M	lib/feed/words.ts
- M	lib/linkedInLinks.ts
- M	lib/schedules.ts

### Working Tree Snapshot

- M  components/SeriesWorkspace.tsx
- M  components/__tests__/SeriesWorkspace.test.tsx
- M  components/feed/AlreadyPosted.tsx
- M  components/feed/__tests__/AlreadyPosted.test.tsx
- M  convex/__tests__/bufferText.test.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/linkedInHistory.ts
- M  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/schema.ts
- M  convex/seriesReview.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/alreadyPosted.ts
- M  lib/feed/answer.ts
- M  lib/feed/words.ts
- M  lib/linkedInLinks.ts
- M  lib/schedules.ts

### Branch

- feat/queue-feed

## 12/24/2026 01:56:46 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/linkedInHistory.ts

### Working Tree Snapshot

- M  convex/linkedInHistory.ts

### Branch

- feat/queue-feed

## 12/24/2026 05:35:42 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/publishing/useCalendarState.ts
- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/_generated/api.d.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/linkedInHistory.ts
- A	convex/linkedInLink.ts
- M	convex/markedByHand.ts
- M	convex/publicationHold.ts
- M	convex/publishing.ts
- M	convex/queueRelease.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/alreadyPosted.ts
- M	lib/feed/answer.ts

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/publishing/useCalendarState.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/_generated/api.d.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/linkedInHistory.ts
- A  convex/linkedInLink.ts
- M  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/publishing.ts
- M  convex/queueRelease.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/alreadyPosted.ts
- M  lib/feed/answer.ts

### Branch

- feat/queue-feed

## 12/24/2026 05:59:06 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/linkedInHistory.ts
- M	convex/linkedInLink.ts
- M	convex/markedByHand.ts
- M	convex/publicationHold.ts
- M	convex/queuePlanning.ts
- M	convex/schema.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/alreadyPosted.ts
- M	lib/feed/classify.ts
- M	lib/feed/words.ts
- M	lib/schedules.ts

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/linkedInHistory.ts
- M  convex/linkedInLink.ts
- M  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/queuePlanning.ts
- M  convex/schema.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/alreadyPosted.ts
- M  lib/feed/classify.ts
- M  lib/feed/words.ts
- M  lib/schedules.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:12:23 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/bufferDestinations.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/linkedInLink.ts
- M	convex/publicationHold.ts
- M	convex/queuePlanning.ts
- M	lib/feed/__tests__/classify.test.ts
- M	lib/feed/answer.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/bufferDestinations.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/linkedInLink.ts
- M  convex/publicationHold.ts
- M  convex/queuePlanning.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/answer.ts
- M  lib/providerAdapters.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:26:13 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- A	convex/calendarPosts.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/linkedInHistory.ts
- M	convex/markedByHand.ts
- M	convex/publishReadiness.ts
- M	convex/publishing.ts
- M	lib/__tests__/bufferReceipt.test.ts
- M	lib/feed/__tests__/suggest.test.ts
- M	lib/feed/suggest.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- A  convex/calendarPosts.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/linkedInHistory.ts
- M  convex/markedByHand.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  lib/__tests__/bufferReceipt.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- M  lib/feed/suggest.ts
- M  lib/providerAdapters.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:35:05 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/_generated/api.d.ts
- M	convex/feedModel.ts
- M	convex/publishReadiness.ts
- M	lib/__tests__/bufferReceipt.test.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/_generated/api.d.ts
- M  convex/feedModel.ts
- M  convex/publishReadiness.ts
- M  lib/__tests__/bufferReceipt.test.ts
- M  lib/providerAdapters.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:40:53 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/queueRelease.test.ts
- M	convex/publishReadiness.ts
- M	lib/__tests__/bufferReceipt.test.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/publishReadiness.ts
- M  lib/__tests__/bufferReceipt.test.ts
- M  lib/providerAdapters.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:43:49 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	lib/__tests__/bufferReceipt.test.ts
- M	lib/providerAdapters.ts

### Working Tree Snapshot

- M  lib/__tests__/bufferReceipt.test.ts
- M  lib/providerAdapters.ts

### Branch

- feat/queue-feed

## 12/24/2026 06:59:08 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/FeedAccount.tsx
- M	components/feed/FeedAnswer.tsx
- M	components/feed/FeedPage.tsx
- M	components/feed/FeedWeeks.tsx
- M	components/feed/FillPanel.tsx
- M	components/feed/NeedsYou.tsx
- M	components/feed/PostPanel.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- A	components/feed/usePin.ts
- A	components/feed/useReturnFocus.ts
- M	components/publishing/PublishingCalendar.tsx
- M	components/publishing/ScheduleReview.tsx
- M	components/publishing/__tests__/ScheduleReview.test.tsx
- M	convex/__tests__/feed.test.ts
- M	convex/feed.ts
- M	e2e/queue.spec.ts
- M	lib/feed/__tests__/words.test.ts
- M	lib/feed/words.ts

### Working Tree Snapshot

- M  components/feed/FeedAccount.tsx
- M  components/feed/FeedAnswer.tsx
- M  components/feed/FeedPage.tsx
- M  components/feed/FeedWeeks.tsx
- M  components/feed/FillPanel.tsx
- M  components/feed/NeedsYou.tsx
- M  components/feed/PostPanel.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- A  components/feed/usePin.ts
- A  components/feed/useReturnFocus.ts
- M  components/publishing/PublishingCalendar.tsx
- M  components/publishing/ScheduleReview.tsx
- M  components/publishing/__tests__/ScheduleReview.test.tsx
- M  convex/__tests__/feed.test.ts
- M  convex/feed.ts
- M  e2e/queue.spec.ts
- M  lib/feed/__tests__/words.test.ts
- M  lib/feed/words.ts

### Branch

- feat/queue-screen

## 12/24/2026 07:36:17 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/crons.ts
- M	convex/feed.ts
- M	convex/feedAlertTables.ts
- M	convex/feedModel.ts
- M	convex/feedWatch.ts
- M	convex/schema.ts
- M	lib/__tests__/sendEmail.test.ts
- M	lib/feed/__tests__/email.test.ts
- M	lib/feed/answer.ts
- M	lib/feed/email.ts
- M	lib/feed/words.ts
- M	lib/sendEmail.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/crons.ts
- M  convex/feed.ts
- M  convex/feedAlertTables.ts
- M  convex/feedModel.ts
- M  convex/feedWatch.ts
- M  convex/schema.ts
- M  lib/__tests__/sendEmail.test.ts
- M  lib/feed/__tests__/email.test.ts
- M  lib/feed/answer.ts
- M  lib/feed/email.ts
- M  lib/feed/words.ts
- M  lib/sendEmail.ts

### Branch

- feat/queue-alerts

## 12/24/2026 07:47:27 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/feedAlertTables.ts
- M	convex/feedModel.ts
- M	convex/feedWatch.ts
- M	lib/__tests__/sendEmail.test.ts
- M	lib/feed/__tests__/email.test.ts
- M	lib/feed/classify.ts
- M	lib/feed/email.ts
- M	lib/sendEmail.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/feedAlertTables.ts
- M  convex/feedModel.ts
- M  convex/feedWatch.ts
- M  lib/__tests__/sendEmail.test.ts
- M  lib/feed/__tests__/email.test.ts
- M  lib/feed/classify.ts
- M  lib/feed/email.ts
- M  lib/sendEmail.ts

### Branch

- feat/queue-alerts

## 12/24/2026 08:00:30 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/cadence.test.ts
- M	convex/__tests__/cohesion.test.ts
- M	convex/__tests__/feedWatch.test.ts
- A	convex/__tests__/postArchive.test.ts
- M	convex/_generated/api.d.ts
- M	convex/bufferLive.ts
- M	convex/cohesion.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedWatch.ts
- M	convex/http.ts
- A	convex/postArchive.ts
- M	convex/publishReadiness.ts
- M	convex/publishing.ts
- M	convex/queue.ts
- M	convex/queuePlanning.ts
- M	convex/queueRelease.ts
- M	convex/schema.ts
- M	convex/seriesArchive.ts
- M	convex/seriesCadence.ts
- M	convex/seriesReview.ts
- M	lib/feed/__tests__/email.test.ts
- M	lib/feed/email.ts

### Working Tree Snapshot

- M  convex/__tests__/cadence.test.ts
- M  convex/__tests__/cohesion.test.ts
- M  convex/__tests__/feedWatch.test.ts
- A  convex/__tests__/postArchive.test.ts
- M  convex/_generated/api.d.ts
- M  convex/bufferLive.ts
- M  convex/cohesion.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedWatch.ts
- M  convex/http.ts
- A  convex/postArchive.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  convex/queue.ts
- M  convex/queuePlanning.ts
- M  convex/queueRelease.ts
- M  convex/schema.ts
- M  convex/seriesArchive.ts
- M  convex/seriesCadence.ts
- M  convex/seriesReview.ts
- M  lib/feed/__tests__/email.test.ts
- M  lib/feed/email.ts

### Branch

- feat/post-archive

## 12/24/2026 08:04:27 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/__tests__/postArchive.test.ts
- M	convex/__tests__/postMedia.test.ts
- M	convex/__tests__/queue.test.ts
- M	convex/__tests__/seriesArchive.test.ts
- M	convex/publishing.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/__tests__/postArchive.test.ts
- M  convex/__tests__/postMedia.test.ts
- M  convex/__tests__/queue.test.ts
- M  convex/__tests__/seriesArchive.test.ts
- M  convex/publishing.ts

### Branch

- feat/post-archive

## 12/24/2026 08:16:40 PST

### Summary

- Touched the captured ideas experience.

### Staged Changes

- M	convex/__tests__/cadence.test.ts
- M	convex/__tests__/cohesion.test.ts
- M	convex/__tests__/postArchive.test.ts
- M	convex/__tests__/queue.test.ts
- M	convex/cohesion.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/ideas.ts
- M	convex/postArchive.ts
- M	convex/publishing.ts
- M	convex/queue.ts
- M	convex/series.ts
- M	convex/seriesCadence.ts
- M	convex/seriesReview.ts

### Working Tree Snapshot

- M  convex/__tests__/cadence.test.ts
- M  convex/__tests__/cohesion.test.ts
- M  convex/__tests__/postArchive.test.ts
- M  convex/__tests__/queue.test.ts
- M  convex/cohesion.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/ideas.ts
- M  convex/postArchive.ts
- M  convex/publishing.ts
- M  convex/queue.ts
- M  convex/series.ts
- M  convex/seriesCadence.ts
- M  convex/seriesReview.ts

### Branch

- feat/post-archive

## 12/24/2026 08:30:56 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/__tests__/postArchive.test.ts
- M	convex/feedAlertTables.ts
- M	convex/feedWatch.ts
- M	convex/postArchive.ts
- M	convex/publishing.ts
- M	convex/schema.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/__tests__/postArchive.test.ts
- M  convex/feedAlertTables.ts
- M  convex/feedWatch.ts
- M  convex/postArchive.ts
- M  convex/publishing.ts
- M  convex/schema.ts

### Branch

- feat/post-archive

## 12/24/2026 10:36:49 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/__tests__/postArchive.test.ts
- M	convex/feedAlertTables.ts
- M	convex/feedWatch.ts
- M	convex/seriesReview.ts
- M	lib/feed/answer.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/__tests__/postArchive.test.ts
- M  convex/feedAlertTables.ts
- M  convex/feedWatch.ts
- M  convex/seriesReview.ts
- M  lib/feed/answer.ts

### Branch

- feat/post-archive

## 12/24/2026 10:47:02 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/bufferDelivery.ts
- M	convex/feedAlertTables.ts
- M	convex/feedWatch.ts
- A	lib/feed/__tests__/answer.test.ts
- M	lib/feed/answer.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/bufferDelivery.ts
- M  convex/feedAlertTables.ts
- M  convex/feedWatch.ts
- A  lib/feed/__tests__/answer.test.ts
- M  lib/feed/answer.ts

### Branch

- feat/post-archive

## 12/24/2026 10:55:04 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	convex/__tests__/postArchive.test.ts
- M	convex/feedWatch.ts
- M	convex/postArchive.ts
- M	lib/feed/__tests__/answer.test.ts
- M	lib/feed/answer.ts
- M	lib/feed/classify.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  convex/__tests__/postArchive.test.ts
- M  convex/feedWatch.ts
- M  convex/postArchive.ts
- M  lib/feed/__tests__/answer.test.ts
- M  lib/feed/answer.ts
- M  lib/feed/classify.ts

### Branch

- feat/post-archive

## 12/24/2026 11:04:01 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feedWatch.test.ts
- M	lib/cadence.ts
- M	lib/feed/__tests__/answer.test.ts
- M	lib/schedules.ts

### Working Tree Snapshot

- M  convex/__tests__/feedWatch.test.ts
- M  lib/cadence.ts
- M  lib/feed/__tests__/answer.test.ts
- M  lib/schedules.ts

### Branch

- feat/post-archive

## 12/24/2026 11:08:35 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx

### Branch

- feat/queue-alerts-screen

## 12/24/2026 11:12:54 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/feed/ArchivedPost.tsx
- M	components/feed/Emails.tsx
- M	components/feed/FeedPage.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	components/shell/QueueCount.tsx
- M	components/shell/Shell.test.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/feed/ArchivedPost.tsx
- M  components/feed/Emails.tsx
- M  components/feed/FeedPage.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  components/shell/QueueCount.tsx
- M  components/shell/Shell.test.tsx

### Branch

- feat/queue-alerts-screen

## 12/24/2026 11:19:12 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/PersistedPublishingPanel.tsx
- M	components/feed/ArchivedPost.tsx
- M	components/feed/Emails.tsx

### Working Tree Snapshot

- M  components/PersistedPublishingPanel.tsx
- M  components/feed/ArchivedPost.tsx
- M  components/feed/Emails.tsx

### Branch

- feat/queue-alerts-screen

## 12/24/2026 11:24:18 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/__tests__/PersistedPublishingPanel.test.tsx
- M	components/feed/ArchivedPost.tsx
- M	components/feed/Emails.tsx
- M	components/feed/FeedPage.tsx
- M	components/feed/__tests__/FeedPage.test.tsx

### Working Tree Snapshot

- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/feed/ArchivedPost.tsx
- M  components/feed/Emails.tsx
- M  components/feed/FeedPage.tsx
- M  components/feed/__tests__/FeedPage.test.tsx

### Branch

- feat/queue-alerts-screen

## 12/24/2026 11:46:29 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feed.ts
- M	convex/feedTables.ts
- M	convex/schema.ts
- M	lib/feed/__tests__/newPost.test.ts
- A	lib/feed/__tests__/numbers.test.ts
- M	lib/feed/newPost.ts
- A	lib/feed/numbers.ts
- M	lib/feed/suggest.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feed.ts
- M  convex/feedTables.ts
- M  convex/schema.ts
- M  lib/feed/__tests__/newPost.test.ts
- A  lib/feed/__tests__/numbers.test.ts
- M  lib/feed/newPost.ts
- A  lib/feed/numbers.ts
- M  lib/feed/suggest.ts

### Branch

- feat/article-posts

## 12/24/2026 11:55:19 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/__tests__/numbers.test.ts
- M	lib/feed/angles.ts
- M	lib/feed/newPost.ts
- M	lib/feed/numbers.ts
- M	lib/feed/suggest.ts
- M	lib/feed/words.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/__tests__/numbers.test.ts
- M  lib/feed/angles.ts
- M  lib/feed/newPost.ts
- M  lib/feed/numbers.ts
- M  lib/feed/suggest.ts
- M  lib/feed/words.ts

### Branch

- feat/article-posts

## 12/24/2026 12:03:38 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feed.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/__tests__/numbers.test.ts
- M	lib/feed/newPost.ts
- M	lib/feed/numbers.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feed.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/__tests__/numbers.test.ts
- M  lib/feed/newPost.ts
- M  lib/feed/numbers.ts

### Branch

- feat/article-posts

## 12/24/2026 12:15:15 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	lib/feed/__tests__/suggest.test.ts
- M	lib/feed/suggest.ts
- M	lib/feed/words.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  lib/feed/__tests__/suggest.test.ts
- M  lib/feed/suggest.ts
- M  lib/feed/words.ts

### Branch

- feat/article-posts

## 12/24/2026 12:28:43 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feedModel.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feedModel.ts

### Branch

- feat/article-posts

## 12/24/2026 13:04:02 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/articlePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feedTables.ts

### Working Tree Snapshot

- M  convex/__tests__/articlePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feedTables.ts

### Branch

- feat/article-post-orders

## 12/24/2026 13:38:04 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/feed.test.ts
- M	convex/__tests__/prepareForPublish.test.ts
- M	convex/__tests__/publishReadiness.test.ts
- M	convex/feed.ts
- M	convex/publishReadiness.ts
- M	convex/queuePlanning.ts
- M	lib/__tests__/queueCapacity.test.ts
- M	lib/queueCapacity.ts
- M	plans/2026-12-24-queue-keep-the-feed-full.md

### Working Tree Snapshot

- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/prepareForPublish.test.ts
- M  convex/__tests__/publishReadiness.test.ts
- M  convex/feed.ts
- M  convex/publishReadiness.ts
- M  convex/queuePlanning.ts
- M  lib/__tests__/queueCapacity.test.ts
- M  lib/queueCapacity.ts
- M  plans/2026-12-24-queue-keep-the-feed-full.md

### Branch

- feat/confirm-ahead

## 12/24/2026 14:10:52 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/JobNotice.tsx
- M	components/feed/WritePanel.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	components/feed/useWriting.ts

### Working Tree Snapshot

- M  components/feed/JobNotice.tsx
- M  components/feed/WritePanel.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  components/feed/useWriting.ts

### Branch

- feat/article-posts-screen

## 12/24/2026 14:22:45 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/JobNotice.tsx
- M	components/feed/WritePanel.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	e2e/queue.spec.ts

### Working Tree Snapshot

- M  components/feed/JobNotice.tsx
- M  components/feed/WritePanel.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  e2e/queue.spec.ts

### Branch

- feat/article-posts-screen

## 12/24/2026 14:31:59 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	e2e/queue.spec.ts

### Working Tree Snapshot

- M  e2e/queue.spec.ts

### Branch

- feat/article-posts-screen

## 12/24/2026 15:28:58 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/prepareForPublish.test.ts
- M	convex/prepareForPublish.ts

### Working Tree Snapshot

- M  convex/__tests__/prepareForPublish.test.ts
- M  convex/prepareForPublish.ts

### Branch

- fix/check-article-in-review

## 12/24/2026 15:50:11 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/topUp.test.ts
- M	convex/topUp.ts
- M	convex/topUpRun.ts
- M	lib/feed/alreadyPosted.ts

### Working Tree Snapshot

- M  convex/__tests__/topUp.test.ts
- M  convex/topUp.ts
- M  convex/topUpRun.ts
- M  lib/feed/alreadyPosted.ts

### Branch

- feat/send-confirmations

## 12/24/2026 15:53:46 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/FeedAnswer.tsx
- M	components/feed/PostPanel.tsx
- M	components/publishing/ScheduleReview.tsx
- M	e2e/queue.spec.ts
- M	lib/feed/__tests__/words.test.ts
- M	lib/feed/words.ts

### Working Tree Snapshot

- M  components/feed/FeedAnswer.tsx
- M  components/feed/PostPanel.tsx
- M  components/publishing/ScheduleReview.tsx
- M  e2e/queue.spec.ts
- M  lib/feed/__tests__/words.test.ts
- M  lib/feed/words.ts

### Branch

- feat/confirm-ahead-screen

## 12/24/2026 16:09:46 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/PostPanel.tsx
- M	components/publishing/ScheduleReview.tsx
- M	components/publishing/__tests__/ScheduleReview.test.tsx
- M	convex/__tests__/topUp.test.ts
- M	convex/__tests__/topUpRuns.test.ts
- M	convex/_generated/api.d.ts
- M	convex/bufferLive.ts
- M	convex/confirmationModel.ts
- M	convex/feed.ts
- M	convex/publicationHold.ts
- M	convex/publishReadiness.ts
- A	convex/queuedCopies.ts
- M	convex/topUp.ts
- M	convex/topUpRun.ts
- M	lib/readBufferQueue.ts
- M	plans/2026-12-24-queue-keep-the-feed-full.md

### Working Tree Snapshot

- M  components/feed/PostPanel.tsx
- M  components/publishing/ScheduleReview.tsx
- M  components/publishing/__tests__/ScheduleReview.test.tsx
- M  convex/__tests__/topUp.test.ts
- M  convex/__tests__/topUpRuns.test.ts
- M  convex/_generated/api.d.ts
- M  convex/bufferLive.ts
- M  convex/confirmationModel.ts
- M  convex/feed.ts
- M  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- A  convex/queuedCopies.ts
- M  convex/topUp.ts
- M  convex/topUpRun.ts
- M  lib/readBufferQueue.ts
- M  plans/2026-12-24-queue-keep-the-feed-full.md

### Branch

- feat/confirm-ahead-screen

## 12/24/2026 16:17:14 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	tests/setup.ts
- M	vitest.config.ts

### Working Tree Snapshot

- M  tests/setup.ts
- M  vitest.config.ts

### Branch

- feat/confirm-ahead-screen

## 12/24/2026 16:40:56 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- A	convex/__tests__/voiceComparison.test.ts
- M	convex/_generated/api.d.ts
- M	convex/articlePosts.ts
- M	convex/feedTables.ts
- M	convex/voice.ts
- A	convex/voiceComparison.ts
- A	convex/writingRuns.ts
- A	lib/__tests__/voiceComparison.test.ts
- A	lib/voiceComparison.ts

### Working Tree Snapshot

- A  convex/__tests__/voiceComparison.test.ts
- M  convex/_generated/api.d.ts
- M  convex/articlePosts.ts
- M  convex/feedTables.ts
- M  convex/voice.ts
- A  convex/voiceComparison.ts
- A  convex/writingRuns.ts
- A  lib/__tests__/voiceComparison.test.ts
- A  lib/voiceComparison.ts

### Branch

- feat/voice-suggestions

## 12/24/2026 16:57:15 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/voiceComparison.test.ts
- M	convex/feedTables.ts
- M	convex/voiceComparison.ts
- M	lib/__tests__/voiceComparison.test.ts
- M	lib/voiceComparison.ts
- M	plans/2026-12-24-queue-keep-the-feed-full.md

### Working Tree Snapshot

- M  convex/__tests__/voiceComparison.test.ts
- M  convex/feedTables.ts
- M  convex/voiceComparison.ts
- M  lib/__tests__/voiceComparison.test.ts
- M  lib/voiceComparison.ts
- M  plans/2026-12-24-queue-keep-the-feed-full.md

### Branch

- feat/voice-suggestions

## 12/24/2026 17:08:20 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/voiceComparison.test.ts
- M	convex/voiceComparison.ts
- M	lib/__tests__/voiceComparison.test.ts
- M	lib/voiceComparison.ts

### Working Tree Snapshot

- M  convex/__tests__/voiceComparison.test.ts
- M  convex/voiceComparison.ts
- M  lib/__tests__/voiceComparison.test.ts
- M  lib/voiceComparison.ts

### Branch

- feat/voice-suggestions

## 12/24/2026 17:21:21 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	app/settings/voice/page.tsx
- M	components/feed/FeedAccount.tsx
- A	components/feed/__tests__/FeedAccount.test.tsx
- A	components/settings/voice/VoiceComparison.tsx
- M	components/settings/voice/VoiceWorkspace.tsx
- A	components/settings/voice/__tests__/VoiceComparison.test.tsx
- M	components/settings/voice/__tests__/VoiceWorkspace.test.tsx
- M	e2e/queue.spec.ts
- M	e2e/test-support/fixtures/queueFeed.fixture.ts
- M	e2e/test-support/fixtures/voice.fixture.ts
- M	e2e/voice.spec.ts

### Working Tree Snapshot

- M  app/settings/voice/page.tsx
- M  components/feed/FeedAccount.tsx
- A  components/feed/__tests__/FeedAccount.test.tsx
- A  components/settings/voice/VoiceComparison.tsx
- M  components/settings/voice/VoiceWorkspace.tsx
- A  components/settings/voice/__tests__/VoiceComparison.test.tsx
- M  components/settings/voice/__tests__/VoiceWorkspace.test.tsx
- M  e2e/queue.spec.ts
- M  e2e/test-support/fixtures/queueFeed.fixture.ts
- M  e2e/test-support/fixtures/voice.fixture.ts
- M  e2e/voice.spec.ts

### Branch

- feat/voice-suggestions-screen

## 12/24/2026 17:28:21 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/settings/voice/VoiceComparison.tsx
- M	components/settings/voice/VoiceWorkspace.tsx
- M	components/settings/voice/__tests__/VoiceComparison.test.tsx
- M	components/settings/voice/__tests__/VoiceWorkspace.test.tsx
- M	e2e/voice.spec.ts
- M	lib/__tests__/voiceComparison.test.ts
- M	lib/voiceComparison.ts

### Working Tree Snapshot

- M  components/settings/voice/VoiceComparison.tsx
- M  components/settings/voice/VoiceWorkspace.tsx
- M  components/settings/voice/__tests__/VoiceComparison.test.tsx
- M  components/settings/voice/__tests__/VoiceWorkspace.test.tsx
- M  e2e/voice.spec.ts
- M  lib/__tests__/voiceComparison.test.ts
- M  lib/voiceComparison.ts

### Branch

- feat/voice-suggestions-screen

## 12/24/2026 17:34:12 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/settings/voice/VoiceWorkspace.tsx
- M	components/settings/voice/__tests__/VoiceWorkspace.test.tsx

### Working Tree Snapshot

- M  components/settings/voice/VoiceWorkspace.tsx
- M  components/settings/voice/__tests__/VoiceWorkspace.test.tsx

### Branch

- feat/voice-suggestions-screen

## 12/24/2026 17:49:44 PST

### Summary

- Updated repository documentation and handoff records.

### Staged Changes

- M	docs/ops-runbook.md
- M	vercel.json

### Working Tree Snapshot

- M  docs/ops-runbook.md
- M  vercel.json

### Branch

- feat/voice-suggestions-screen

## 12/24/2026 23:28:50 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/FeedAccount.tsx
- M	components/feed/FeedPage.tsx
- M	components/feed/FeedWeeks.tsx
- M	components/feed/FillPanel.tsx
- A	components/feed/MarkedArticles.tsx
- M	components/feed/PostPanel.tsx
- M	components/feed/PromoteArticles.tsx
- M	components/feed/WritePanel.tsx
- M	components/feed/__tests__/FeedAccount.test.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	components/feed/types.ts
- M	components/feed/useWriting.ts
- A	convex/__tests__/profilePosts.test.ts
- M	convex/articleDependencies.ts
- M	convex/articlePosts.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedTables.ts
- M	convex/schema.ts
- M	e2e/queue.spec.ts
- M	e2e/test-support/fixtures/queueFeed.fixture.ts
- M	lib/__tests__/corvoWriting.test.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/__tests__/schedule.test.ts
- M	lib/feed/__tests__/suggest.test.ts
- A	lib/feed/accounts.ts
- M	lib/feed/newPost.ts
- M	lib/feed/schedule.ts
- M	lib/feed/suggest.ts
- M	lib/feed/words.ts
- M	lib/humanizer/__tests__/corvoOverlay.test.ts
- M	lib/humanizer/__tests__/patterns.test.ts
- M	lib/humanizer/brandRules.ts

### Working Tree Snapshot

- M  components/feed/FeedAccount.tsx
- M  components/feed/FeedPage.tsx
- M  components/feed/FeedWeeks.tsx
- M  components/feed/FillPanel.tsx
- A  components/feed/MarkedArticles.tsx
- M  components/feed/PostPanel.tsx
- M  components/feed/PromoteArticles.tsx
- M  components/feed/WritePanel.tsx
- M  components/feed/__tests__/FeedAccount.test.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  components/feed/types.ts
- M  components/feed/useWriting.ts
- A  convex/__tests__/profilePosts.test.ts
- M  convex/articleDependencies.ts
- M  convex/articlePosts.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/schema.ts
- M  e2e/queue.spec.ts
- M  e2e/test-support/fixtures/queueFeed.fixture.ts
- M  lib/__tests__/corvoWriting.test.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/__tests__/schedule.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- A  lib/feed/accounts.ts
- M  lib/feed/newPost.ts
- M  lib/feed/schedule.ts
- M  lib/feed/suggest.ts
- M  lib/feed/words.ts
- M  lib/humanizer/__tests__/corvoOverlay.test.ts
- M  lib/humanizer/__tests__/patterns.test.ts
- M  lib/humanizer/brandRules.ts

### Branch

- feat/profile-article-posts

## 12/24/2026 23:43:52 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/FeedPage.tsx
- M	components/feed/PostPanel.tsx
- M	components/feed/WritePanel.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	convex/__tests__/profilePosts.test.ts
- M	convex/articleDependencies.ts
- M	convex/articlePosts.ts
- M	convex/campaignAccess.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/schema.ts
- M	e2e/queue.spec.ts
- M	e2e/test-support/fixtures/queueFeed.fixture.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/__tests__/suggest.test.ts
- A	lib/feed/draftChecks.ts
- M	lib/feed/email.ts
- M	lib/feed/newPost.ts
- M	lib/feed/suggest.ts

### Working Tree Snapshot

- M  components/feed/FeedPage.tsx
- M  components/feed/PostPanel.tsx
- M  components/feed/WritePanel.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  convex/__tests__/profilePosts.test.ts
- M  convex/articleDependencies.ts
- M  convex/articlePosts.ts
- M  convex/campaignAccess.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/schema.ts
- M  e2e/queue.spec.ts
- M  e2e/test-support/fixtures/queueFeed.fixture.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- A  lib/feed/draftChecks.ts
- M  lib/feed/email.ts
- M  lib/feed/newPost.ts
- M  lib/feed/suggest.ts

### Branch

- feat/profile-article-posts

## 12/24/2026 23:49:36 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	convex/__tests__/profilePosts.test.ts

### Working Tree Snapshot

- M  convex/__tests__/profilePosts.test.ts

### Branch

- feat/profile-article-posts

## 12/24/2026 23:58:14 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/PromoteArticles.tsx
- M	components/feed/WritePanel.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	components/feed/useWriting.ts
- M	convex/__tests__/profilePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/feed.ts
- M	convex/feedModel.ts
- M	convex/feedTables.ts
- M	e2e/queue.spec.ts
- M	e2e/test-support/fixtures/queueFeed.fixture.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/__tests__/suggest.test.ts
- M	lib/feed/draftChecks.ts
- M	lib/feed/newPost.ts
- M	lib/feed/suggest.ts

### Working Tree Snapshot

- M  components/feed/PromoteArticles.tsx
- M  components/feed/WritePanel.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  components/feed/useWriting.ts
- M  convex/__tests__/profilePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  e2e/queue.spec.ts
- M  e2e/test-support/fixtures/queueFeed.fixture.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- M  lib/feed/draftChecks.ts
- M  lib/feed/newPost.ts
- M  lib/feed/suggest.ts

### Branch

- feat/profile-article-posts

## 12/25/2026 00:06:51 PST

### Summary

- Refreshed documentation for the current repository state.

### Staged Changes

- M	components/feed/FeedPage.tsx
- M	components/feed/__tests__/FeedPage.test.tsx
- M	convex/__tests__/profilePosts.test.ts
- M	convex/articlePosts.ts
- M	convex/campaignAccess.ts
- M	convex/feedModel.ts
- M	lib/feed/__tests__/newPost.test.ts
- M	lib/feed/newPost.ts

### Working Tree Snapshot

- M  components/feed/FeedPage.tsx
- M  components/feed/__tests__/FeedPage.test.tsx
- M  convex/__tests__/profilePosts.test.ts
- M  convex/articlePosts.ts
- M  convex/campaignAccess.ts
- M  convex/feedModel.ts
- M  lib/feed/__tests__/newPost.test.ts
- M  lib/feed/newPost.ts

### Branch

- feat/profile-article-posts
