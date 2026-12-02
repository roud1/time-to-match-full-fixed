import { NextResponse } from "next/server"
import { detectLocale, isLocale, parseAcceptLanguage } from "@/client/lib/i18n/config"
import type { NextRequest } from "next/server"
import {
  isProtectedAppPath,
  isProtectedApiPath,
  isRequestAuthenticated,
  hasRefreshCookie,
  buildRefreshRedirectUrl,
  isDemoModeEnv,
} from "@/server/auth/middleware-auth"
import { publicUrl } from "@/server/http/public-url"

function corsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin")
  const allowed =
    process.env.CORS_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? []
  if (!origin || !allowed.includes(origin)) return {}
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  }
}

function applySecurityHeaders(res: NextResponse, request: NextRequest) {
  res.headers.set("X-Content-Type-Options", "nosniff")
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  res.headers.set("X-Frame-Options", "DENY")
  res.headers.set("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)")

  if (request.headers.get("x-forwarded-proto") === "https") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload")
  }

  // Content-Security-Policy
  // Covers: Pusher (ws + api), Stripe (js + checkout), Sentry, S3/R2 media
  const pusherCluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER || "eu"
  const photoCdn = [
    process.env.S3_PUBLIC_URL,
    process.env.AWS_S3_PUBLIC_URL,
    process.env.PHOTO_CDN_HOST,
  ]
    .filter(Boolean)
    .join(" ")

  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://browser.sentry-cdn.com https://pagead2.googlesyndication.com https://www.googletagmanager.com`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' https://fonts.gstatic.com data:`,
    `img-src 'self' data: blob: https://images.unsplash.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net ${photoCdn}`,
    `connect-src 'self' https://api.stripe.com https://*.sentry.io https://sentry.io`
      + ` wss://ws-${pusherCluster}.pusher.com wss://ws-${pusherCluster}.pusher.com`
      + ` https://sockjs-${pusherCluster}.pusher.com https://api-${pusherCluster}.pusher.com`
      + ` https://pagead2.googlesyndication.com`,
    `frame-src https://js.stripe.com https://hooks.stripe.com https://googleads.g.doubleclick.net`,
    `worker-src 'self' blob:`,
    `media-src 'self' blob: ${photoCdn}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `upgrade-insecure-requests`,
  ].join("; ")

  res.headers.set("Content-Security-Policy", csp)

  for (const [k, v] of Object.entries(corsHeaders(request))) {
    res.headers.set(k, v)
  }
}

/**
 * CSRF guard for every state-changing API call: a browser request coming from another site
 * (its Origin is neither this host nor an allowed CORS origin) is refused before any handler
 * runs. Server-to-server calls (webhooks, cron) send no Origin and are unaffected; Bearer-token
 * clients carry no cookies and are exempt.
 */
function isCrossSiteMutation(request: NextRequest): boolean {
  const method = request.method.toUpperCase()
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false
  if (request.headers.get("authorization")?.startsWith("Bearer ")) return false
  const origin = request.headers.get("origin")
  if (!origin) return request.headers.get("sec-fetch-site") === "cross-site"
  const allowed =
    process.env.CORS_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? []
  if (allowed.includes(origin)) return false
  const hosts = [request.headers.get("x-forwarded-host")?.split(",")[0]?.trim(), request.headers.get("host")]
  try {
    return !hosts.includes(new URL(origin).host)
  } catch {
    return true
  }
}

function unauthorizedApiResponse(request: NextRequest): NextResponse {
  const res = NextResponse.json(
    { error: "unauthenticated", message: "Invalid or expired session" },
    { status: 401 }
  )
  applySecurityHeaders(res, request)
  return res
}

/**
 * Edge middleware auth:
 * - Protected pages: require valid access JWT (or demo session); auto-refresh via redirect when refresh cookie exists.
 * - Protected API routes: require valid access JWT (or demo); clients call POST /api/v1/auth/refresh on 401.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname

  if (path.startsWith("/api/") && request.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: corsHeaders(request) })
  }

  if (path.startsWith("/api/") && isCrossSiteMutation(request)) {
    const res = NextResponse.json({ error: "csrf_failed", message: "Cross-site request refused" }, { status: 403 })
    applySecurityHeaders(res, request)
    return res
  }

  const demoMode = isDemoModeEnv()
  const authenticated = await isRequestAuthenticated(request)

  if (isProtectedAppPath(path) && !authenticated) {
    if (!demoMode && hasRefreshCookie(request)) {
      const returnPath = `${path}${request.nextUrl.search}`
      return NextResponse.redirect(buildRefreshRedirectUrl(request, returnPath))
    }
    // Native app launched at /app without a session: show the welcome screen instead of the login form.
    if (path === "/app" && (request.headers.get("user-agent") ?? "").includes("TTMApp")) {
      return NextResponse.redirect(publicUrl(request, "/"))
    }
    const login = publicUrl(request, "/login")
    login.searchParams.set("next", `${path}${request.nextUrl.search}`)
    return NextResponse.redirect(login)
  }

  if (isProtectedApiPath(path) && !authenticated) {
    return unauthorizedApiResponse(request)
  }

  // Locale for server rendering (html lang + first paint): the user's choice (ttm-locale cookie),
  // otherwise the browser / device language. Passed as a REQUEST header so layout.tsx can read it.
  const localeCookie = request.cookies.get("ttm-locale")?.value
  const locale =
    localeCookie && isLocale(localeCookie)
      ? localeCookie
      : detectLocale(parseAcceptLanguage(request.headers.get("accept-language")))
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-locale", locale)

  const res = NextResponse.next({ request: { headers: requestHeaders } })
  applySecurityHeaders(res, request)

  return res
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|images/).*)"],
}
