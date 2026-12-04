import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A stray package-lock.json in a parent folder on this machine otherwise
  // confuses Turbopack's root-detection heuristic.
  turbopack: {
    root: path.join(__dirname),
  },
  // Lets the ngrok tunnel used for local Instagram OAuth testing request
  // dev-only assets/endpoints. Dev-only setting — has no effect on production.
  allowedDevOrigins: ["example.ngrok-free.dev"],
  // Next.js's own dev-server request log otherwise prints the full incoming
  // URL for every request, including the OAuth `code` query param on this
  // callback. Dev-only (per Next's docs, doesn't affect production builds)
  // and scoped to just this one route — doesn't touch request handling.
  logging: {
    incomingRequests: {
      ignore: [/\/api\/instagram\/callback/],
    },
  },
};

export default nextConfig;
