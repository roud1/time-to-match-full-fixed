import { withSentryConfig } from "@sentry/nextjs"

/** @type {import('next').NextConfig} */

// Build remotePatterns from env so S3/R2/CDN photos work in production.
// Reads: S3_PUBLIC_URL, PHOTO_CDN_HOST, AWS_S3_PUBLIC_URL (any combination)
function buildRemotePatterns() {
  const patterns = [
    // Always allow Unsplash (demo/placeholder images)
    { protocol: "https", hostname: "images.unsplash.com", pathname: "/**" },
  ]

  const extraHosts = [
    process.env.S3_PUBLIC_URL,
    process.env.AWS_S3_PUBLIC_URL,
    process.env.PHOTO_CDN_HOST,
  ]
    .filter(Boolean)
    .map((raw) => {
      try {
        // Accept full URLs (https://...) or bare hostnames
        const url = raw.startsWith("http") ? new URL(raw) : new URL(`https://${raw}`)
        return url.hostname
      } catch {
        return null
      }
    })
    .filter(Boolean)

  for (const hostname of new Set(extraHosts)) {
    patterns.push({ protocol: "https", hostname, pathname: "/**" })
  }

  return patterns
}

const nextConfig = {
  output: "standalone",
  poweredByHeader: false,
  compress: true,
  serverExternalPackages: ["postgres", "bcryptjs"],
  experimental: {
    optimizePackageImports: ["lucide-react"],
    // Every page is dynamic (the root layout reads the locale header), so by default the client
    // router re-requests a screen on each tap and re-prefetches every dock link after each
    // navigation. Screens load their data from the API themselves, so reusing the router's copy
    // for 30 s only skips those repeat round trips to the (small) server.
    staleTimes: { dynamic: 30 },
  },
  // Files in public/ are served with max-age=0, so every launch re-asks the (small) server for the
  // fonts and brand images. They change only with a deploy, rarely: let the phone keep them.
  async headers() {
    const week = "public, max-age=604800, stale-while-revalidate=2592000"
    return [
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=31536000" }] },
      ...["kairo", "brand", "icons", "images", "demo"].map((dir) => ({
        source: `/${dir}/:path*`,
        headers: [{ key: "Cache-Control", value: week }],
      })),
    ]
  },
  images: {
    // WebP only: AVIF encoding costs several times more CPU, too slow on the small free server.
    formats: ["image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200],
    imageSizes: [128, 256, 384],
    remotePatterns: buildRemotePatterns(),
  },
}

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  disableLogger: true,
  automaticVercelMonitors: false,
})
