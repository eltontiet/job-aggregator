import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Linting is not configured yet; don't fail production builds on it.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
