import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev server blocks its scripts on any hostname but localhost, which leaves
  // a blank page on a phone opened through a tunnel. This only affects `next dev`.
  allowedDevOrigins: ["*.trycloudflare.com"],
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
