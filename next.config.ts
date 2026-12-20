import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

function resolveTurbopackRoot(): string {
  const projectDir = fs.realpathSync(path.join(__dirname));
  const nodeModulesPath = path.join(projectDir, "node_modules");
  if (!fs.existsSync(nodeModulesPath)) return projectDir;

  const realNodeModules = fs.realpathSync(nodeModulesPath);
  const rel = path.relative(projectDir, realNodeModules);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    return projectDir;
  }

  // Git worktrees symlink node_modules to the main checkout; Turbopack rejects
  // symlinks that escape turbopack.root, so widen root to their common ancestor.
  let ancestor = projectDir;
  while (true) {
    const relFromAncestor = path.relative(ancestor, realNodeModules);
    if (!relFromAncestor.startsWith("..") && !path.isAbsolute(relFromAncestor)) {
      return ancestor;
    }
    const parent = path.dirname(ancestor);
    if (parent === ancestor) return projectDir;
    ancestor = parent;
  }
}

const isDevelopment = process.env.NODE_ENV === "development";
const allowedDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  // A stray package-lock.json in a parent folder on this machine otherwise
  // confuses Turbopack's root-detection heuristic.
  turbopack: {
    root: resolveTurbopackRoot(),
  },
  ...(isDevelopment
    ? {
        // Optional comma-separated tunnel hostnames (e.g. ngrok) for local
        // Instagram OAuth testing. Strictly restricted to development mode.
        ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
        // Next.js's own dev-server request log otherwise prints the full incoming
        // URL for every request, including the OAuth `code` query param on this
        // callback. Scoped strictly to development mode.
        logging: {
          incomingRequests: {
            ignore: [/\/api\/instagram\/callback/],
          },
        },
      }
    : {}),
};

export default nextConfig;
