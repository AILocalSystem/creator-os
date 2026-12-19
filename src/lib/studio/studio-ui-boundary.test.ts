import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();
const STUDIO_COMPONENTS_DIR = path.join(ROOT_DIR, "src", "components", "studio");

const FORBIDDEN_IMPORT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "@/lib/db", regex: /from\s+["']@\/lib\/db["']/ },
  { label: "@/lib/env", regex: /from\s+["']@\/lib\/env["']/ },
  { label: "generate-content", regex: /from\s+["'][^"']*generate-content[^"']*["']/ },
  { label: "@/lib/studio/provider", regex: /from\s+["']@\/lib\/studio\/provider["']/ },
  { label: "@/lib/studio/prompt", regex: /from\s+["']@\/lib\/studio\/prompt["']/ },
  { label: "@/lib/ai/*", regex: /from\s+["']@\/lib\/ai\// },
  { label: "@prisma/client", regex: /from\s+["']@prisma\/client["']/ },
];

function listStudioComponentFiles(): string[] {
  const entries = fs.readdirSync(STUDIO_COMPONENTS_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => path.join(STUDIO_COMPONENTS_DIR, entry.name))
    .sort();
}

test("studio client components and nav.tsx never import server-only modules", () => {
  const componentFiles = listStudioComponentFiles();
  assert.ok(componentFiles.length > 0, "Expected studio component files under src/components/studio/");

  const targets = [
    ...componentFiles,
    path.join(ROOT_DIR, "src", "components", "nav.tsx"),
    path.join(ROOT_DIR, "src", "lib", "studio", "constants.ts"),
    path.join(ROOT_DIR, "src", "lib", "studio", "schema.ts"),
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

    if (filePath.endsWith(".tsx")) {
      const firstLine = content.trimStart().split(/\r?\n/)[0]?.trim();
      assert.ok(
        firstLine === '"use client";' || firstLine === "'use client';",
        `${relPath} must declare "use client" at top of file`
      );
    }
  }
});

test("nav.tsx includes the 7 creator navigation routes in expected order", () => {
  const navPath = path.join(ROOT_DIR, "src", "components", "nav.tsx");
  const content = fs.readFileSync(navPath, "utf8");

  const expectedLinks = [
    { href: "/today", label: "Today" },
    { href: "/opportunities", label: "Ideas" },
    { href: "/studio", label: "Studio" },
    { href: "/studio/calendar", label: "Calendar" },
    { href: "/analytics", label: "Analytics" },
    { href: "/comments", label: "Comments" },
    { href: "/accounts", label: "Instagram" },
  ];

  let prevIdx = -1;
  for (const item of expectedLinks) {
    const hrefToken = `href: "${item.href}"`;
    const idx = content.indexOf(hrefToken);
    assert.ok(idx !== -1, `nav.tsx must include link ${item.href}`);
    assert.ok(
      content.includes(`label: "${item.label}"`),
      `nav.tsx must include label ${item.label}`
    );
    assert.ok(idx > prevIdx, `nav.tsx must place ${item.href} after previous nav item`);
    prevIdx = idx;
  }

  for (const removedHref of ['href: "/"', 'href: "/content"', 'href: "/leads"']) {
    assert.equal(
      content.includes(removedHref),
      false,
      `nav.tsx must not include consolidated route ${removedHref}`
    );
  }
});
