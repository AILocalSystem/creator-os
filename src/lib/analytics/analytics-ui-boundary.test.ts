import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();
const ANALYTICS_COMPONENTS_DIR = path.join(
  ROOT_DIR,
  "src",
  "components",
  "analytics"
);

const FORBIDDEN_IMPORT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "@/lib/db", regex: /from\s+["']@\/lib\/db["']/ },
  { label: "@/lib/env", regex: /from\s+["']@\/lib\/env["']/ },
  { label: "@prisma/client", regex: /from\s+["']@prisma\/client["']/ },
  {
    label: "@/lib/analytics/performance-context",
    regex: /from\s+["'][^"']*performance-context[^"']*["']/,
  },
  { label: "@/lib/ai/*", regex: /from\s+["']@\/lib\/ai\// },
];

const TYPE_ONLY_ALLOWED_MODULES = [
  "@/lib/analytics/queries",
  "@/lib/analytics/reconcile",
  "@/lib/analytics/sync-insights",
  "@/lib/intelligence/readiness",
  "@/lib/intelligence/classify-content",
] as const;

function hasRuntimeImportFromModule(content: string, modulePath: string): boolean {
  const escaped = modulePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(
    `(?:^|\\n)\\s*import\\s+([^;]*?)\\s+from\\s+["']${escaped}["']`,
    "g"
  );
  for (const match of content.matchAll(regex)) {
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
      if (
        specifiers.length > 0 &&
        specifiers.every((s) => s.startsWith("type "))
      ) {
        continue;
      }
    }
    return true;
  }
  return false;
}

function listAnalyticsComponentFiles(): string[] {
  const entries = fs.readdirSync(ANALYTICS_COMPONENTS_DIR, {
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => path.join(ANALYTICS_COMPONENTS_DIR, entry.name))
    .sort();
}

test("analytics client components start with 'use client' and never import server-only modules", () => {
  const componentFiles = listAnalyticsComponentFiles();
  assert.ok(
    componentFiles.length >= 6,
    "Expected all analytics UI components under src/components/analytics/"
  );

  const targets = [
    ...componentFiles,
    path.join(ROOT_DIR, "src", "lib", "analytics", "metrics.ts"),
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

    for (const mod of TYPE_ONLY_ALLOWED_MODULES) {
      assert.equal(
        hasRuntimeImportFromModule(content, mod),
        false,
        `${relPath} may only use \`import type\` from ${mod}`
      );
    }

    if (filePath.endsWith(".tsx")) {
      const firstLine = content.trimStart().split(/\r?\n/)[0]?.trim();
      assert.ok(
        firstLine === '"use client";' || firstLine === "'use client';",
        `${relPath} must declare "use client" at top of file`
      );
    }
  }
});

test("nav.tsx places Analytics between Calendar and Comments while preserving consolidated creator routes", () => {
  const navPath = path.join(ROOT_DIR, "src", "components", "nav.tsx");
  const content = fs.readFileSync(navPath, "utf8");

  const expectedLinks = [
    "/today",
    "/opportunities",
    "/studio",
    "/studio/calendar",
    "/analytics",
    "/comments",
    "/accounts",
  ];
  for (const href of expectedLinks) {
    assert.ok(
      content.includes(`href: "${href}"`),
      `nav.tsx must retain link ${href}`
    );
  }

  for (const retiredHref of ["/", "/content", "/leads"]) {
    assert.equal(
      content.includes(`href: "${retiredHref}"`),
      false,
      `nav.tsx must retire top-level link ${retiredHref}`
    );
  }

  const oppIdx = content.indexOf('href: "/opportunities"');
  const studioIdx = content.indexOf('href: "/studio"');
  const calendarIdx = content.indexOf('href: "/studio/calendar"');
  const analyticsIdx = content.indexOf('href: "/analytics"');
  const commentsIdx = content.indexOf('href: "/comments"');

  assert.ok(
    oppIdx !== -1 &&
      studioIdx !== -1 &&
      calendarIdx !== -1 &&
      analyticsIdx !== -1 &&
      commentsIdx !== -1 &&
      oppIdx < studioIdx &&
      studioIdx < calendarIdx &&
      calendarIdx < analyticsIdx &&
      analyticsIdx < commentsIdx,
    "nav.tsx must preserve /opportunities < /studio < /studio/calendar < /analytics < /comments"
  );
});

test("src/lib/intelligence/pattern-discovery.ts is strictly client-safe and imports no server-only modules", () => {
  const targetPath = path.join(
    ROOT_DIR,
    "src",
    "lib",
    "intelligence",
    "pattern-discovery.ts"
  );
  const content = fs.readFileSync(targetPath, "utf8");
  const relPath = path.relative(ROOT_DIR, targetPath);

  const serverForbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
    ...FORBIDDEN_IMPORT_PATTERNS,
    { label: "node:*", regex: /from\s+["']node:[^"']+["']/ },
  ];

  for (const { label, regex } of serverForbiddenPatterns) {
    assert.equal(
      regex.test(content),
      false,
      `${relPath} must not import ${label} across the client boundary`
    );
  }

  for (const mod of [
    ...TYPE_ONLY_ALLOWED_MODULES,
    "@/lib/intelligence/performance-intelligence",
  ]) {
    assert.equal(
      hasRuntimeImportFromModule(content, mod),
      false,
      `${relPath} may only use \`import type\` from ${mod}`
    );
  }
});

test("src/lib/intelligence/recommendation-outcome.ts is strictly client-safe and imports no server-only modules", () => {
  const targetPath = path.join(
    ROOT_DIR,
    "src",
    "lib",
    "intelligence",
    "recommendation-outcome.ts"
  );
  const content = fs.readFileSync(targetPath, "utf8");
  const relPath = path.relative(ROOT_DIR, targetPath);

  const serverForbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
    ...FORBIDDEN_IMPORT_PATTERNS,
    { label: "node:*", regex: /from\s+["']node:[^"']+["']/ },
  ];

  for (const { label, regex } of serverForbiddenPatterns) {
    assert.equal(
      regex.test(content),
      false,
      `${relPath} must not import ${label} across the client boundary`
    );
  }

  for (const mod of [
    ...TYPE_ONLY_ALLOWED_MODULES,
    "@/lib/intelligence/performance-intelligence",
    "@/lib/studio/schema",
  ]) {
    assert.equal(
      hasRuntimeImportFromModule(content, mod),
      false,
      `${relPath} may only use \`import type\` from ${mod}`
    );
  }
});
