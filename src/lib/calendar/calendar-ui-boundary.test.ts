import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();
const CALENDAR_COMPONENTS_DIR = path.join(ROOT_DIR, "src", "components", "calendar");

const FORBIDDEN_IMPORT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "@/lib/db", regex: /from\s+["']@\/lib\/db["']/ },
  { label: "@/lib/env", regex: /from\s+["']@\/lib\/env["']/ },
  { label: "@/lib/calendar/schedule", regex: /from\s+["']@\/lib\/calendar\/schedule["']/ },
  { label: "generate-content", regex: /from\s+["'][^"']*generate-content[^"']*["']/ },
  { label: "@/lib/studio/provider", regex: /from\s+["']@\/lib\/studio\/provider["']/ },
  { label: "@/lib/studio/prompt", regex: /from\s+["']@\/lib\/studio\/prompt["']/ },
  { label: "@/lib/ai/*", regex: /from\s+["']@\/lib\/ai\// },
  { label: "@prisma/client", regex: /from\s+["']@prisma\/client["']/ },
  { label: "node:*", regex: /from\s+["']node:[^"']+["']/ },
];

// Any import from `@/lib/calendar/queries` inside client modules must be type-only.
const IMPORT_FROM_QUERIES_REGEX =
  /(?:^|\n)\s*import\s+([^;]*?)\s+from\s+["']@\/lib\/calendar\/queries["']/g;

function hasRuntimeImportFromQueries(content: string): boolean {
  for (const match of content.matchAll(IMPORT_FROM_QUERIES_REGEX)) {
    const clause = (match[1] ?? "").trim();
    if (clause.startsWith("type ")) {
      continue;
    }
    if (clause.startsWith("{") && clause.endsWith("}")) {
      const inner = clause.slice(1, -1).trim();
      const specifiers = inner
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (specifiers.length > 0 && specifiers.every((s) => s.startsWith("type "))) {
        continue;
      }
    }
    return true;
  }
  return false;
}

function listCalendarComponentFiles(): string[] {
  const entries = fs.readdirSync(CALENDAR_COMPONENTS_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => path.join(CALENDAR_COMPONENTS_DIR, entry.name))
    .sort();
}

test("calendar client components and client-safe modules never import server-only modules", () => {
  const componentFiles = listCalendarComponentFiles();
  assert.ok(
    componentFiles.length >= 8,
    "Expected all calendar UI components under src/components/calendar/"
  );

  const targets = [
    ...componentFiles,
    path.join(ROOT_DIR, "src", "lib", "calendar", "timezone.ts"),
    path.join(ROOT_DIR, "src", "lib", "calendar", "lifecycle.ts"),
    path.join(ROOT_DIR, "src", "lib", "calendar", "planning-insights.ts"),
  ];

  for (const filePath of targets) {
    const content = fs.readFileSync(filePath, "utf8");
    const relPath = path.relative(ROOT_DIR, filePath);

    for (const { label, regex } of FORBIDDEN_IMPORT_PATTERNS) {
      assert.equal(
        regex.test(content),
        false,
        `${relPath} must not import ${label} across the client boundary`
      );
    }

    assert.equal(
      hasRuntimeImportFromQueries(content),
      false,
      `${relPath} may only use \`import type\` from @/lib/calendar/queries`
    );

    if (filePath.endsWith(".tsx")) {
      const firstLine = content.trimStart().split(/\r?\n/)[0]?.trim();
      assert.ok(
        firstLine === '"use client";' || firstLine === "'use client';",
        `${relPath} must declare "use client" at top of file`
      );
    }
  }
});

test("nav.tsx places Calendar right after Studio and distinguishes /studio from /studio/calendar", () => {
  const navPath = path.join(ROOT_DIR, "src", "components", "nav.tsx");
  const content = fs.readFileSync(navPath, "utf8");

  const studioIdx = content.indexOf('href: "/studio"');
  const calendarIdx = content.indexOf('href: "/studio/calendar"');
  const analyticsIdx = content.indexOf('href: "/analytics"');

  assert.ok(studioIdx !== -1, "nav.tsx must include /studio");
  assert.ok(calendarIdx !== -1, "nav.tsx must include /studio/calendar");
  assert.ok(analyticsIdx !== -1, "nav.tsx must include /analytics");
  assert.ok(
    studioIdx < calendarIdx && calendarIdx < analyticsIdx,
    "nav.tsx must place /studio/calendar after /studio and before /analytics"
  );
  assert.ok(
    content.includes('pathname !== "/studio/calendar"'),
    "nav.tsx must exclude /studio/calendar when highlighting /studio"
  );
});
