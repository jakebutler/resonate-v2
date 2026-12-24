import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const publishing = join(root, "components/publishing");
const panel = join(root, "components/PersistedPublishingPanel.tsx");
const moduleNames = [
  "calendarView.ts", "calendarItem.ts", "filterOptions.ts", "PublishingFilters.tsx",
  "PublishingCalendar.tsx", "PostDetail.tsx", "PostComposer.tsx", "BlogFields.tsx",
  "usePublishingActions.ts", "useCalendarState.ts", "PostMediaEditor.tsx",
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.[cm]?[jt]sx?$/.test(path) ? [path] : [];
  });
}

describe("publishing extraction boundaries", () => {
  it("keeps the public panel under 300 lines and the ten named modules under 800", () => {
    expect(readFileSync(panel, "utf8").trimEnd().split("\n").length).toBeLessThan(300);
    expect(readdirSync(publishing).filter(name => name !== "__tests__" && name !== "ScheduleReview.tsx").sort()).toEqual([...moduleNames].sort());
    for (const name of moduleNames) {
      expect(readFileSync(join(publishing, name), "utf8").trimEnd().split("\n").length, name).toBeLessThanOrEqual(800);
    }
  });
  it("keeps the original client boundary and introduces no context or provider", () => {
    expect(readFileSync(panel, "utf8")).toMatch(/^"use client";/);
    for (const name of moduleNames) {
      const source = readFileSync(join(publishing, name), "utf8");
      expect(source, name).not.toMatch(/^['"]use client['"]/m);
      expect(source, name).not.toMatch(/\bcreateContext\s*\(|<\w+(?:\.Provider|Provider)\b/);
    }
  });
  it("lets only the public panel and tests import the extracted modules from outside", () => {
    const violations: string[] = [];
    for (const area of ["app", "components", "lib", "convex", "scripts"]) {
      for (const path of sourceFiles(join(root, area))) {
        if (path === panel || path.startsWith(publishing + "/") || /\/__tests__\/|\.(test|spec)\.[jt]sx?$/.test(path)) continue;
        const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
        function visit(node: ts.Node) {
          const specifier = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
            ? node.moduleSpecifier
            : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
              ? node.arguments[0] : undefined;
          if (specifier && ts.isStringLiteral(specifier)) {
            const value = specifier.text;
            const target = value.startsWith("@/") ? resolve(root, value.slice(2)) : resolve(dirname(path), value);
            if (target.startsWith(publishing + "/") && target !== join(publishing, "ScheduleReview")) violations.push(`${path}: ${value}`);
          }
          ts.forEachChild(node, visit);
        }
        visit(source);
      }
    }
    expect(violations).toEqual([]);
  }, 15_000); // Parsing every source file under CI coverage can exceed five seconds.
});
