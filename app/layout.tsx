import "@/client/components/app-mode/app-mode.css"
import { AppModeSync } from "@/client/components/app-mode/app-mode-sync"
import { AndroidBackHandler } from "@/client/components/app-mode/android-back-handler"
import { NavHistoryTracker } from "@/client/components/app-mode/nav-history-tracker"
import { Suspense } from "react"
import { LvThemeSync } from "@/client/components/app-mode/lv-theme-sync"
import { lvThemeInitScript } from "@/client/lib/lv-theme"
import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { fontBody, fontDisplay, fontLandingBody } from "@/client/lib/fonts"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import "./globals.css"
import "./typography.css"
import { I18nProvider } from "@/client/lib/i18n"
import { getLocaleScriptPath } from "@/client/lib/i18n/messages-server"
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/client/lib/i18n/config"
import { pageMetadataFor, requestLocale } from "@/server/i18n/page-metadata"
import { QueryProvider } from "@/client/components/providers/query-provider"
import { SiteBackground } from "@/client/components/site-background"
import { MobileScreenTransition } from "@/client/components/mobile/mobile-screen-transition"
import { ServiceWorkerRegister } from "@/client/components/pwa/service-worker-register"
import { PushSubscriptionBootstrap } from "@/client/components/pwa/push-subscription-bootstrap"
import { NativePushBootstrap } from "@/client/components/pwa/native-push-bootstrap"
import { ConnectionGuard } from "@/client/components/app-mode/connection-guard"
import { FloatingChrome } from "@/client/components/floating-chrome"
import { ThemeProvider } from "@/client/components/theme/theme-provider"
import { ThemeScript } from "@/client/components/theme/theme-script"
import { Toaster } from "@/client/components/ui/sonner"
import { AdSenseScript } from "@/client/components/ads/adsense-script"
import { AchievementProvider } from "@/client/components/gamification/achievement-provider"

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"

const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "Kairo",
  title: {
    default: "Kairo — Мэтч живёт 24 часа",
    template: "%s · Kairo",
  },
  description:
    "Премиальное приложение для знакомств. У каждого мэтча — 24 часа, чтобы зажечь диалог.",
  keywords: ["знакомства", "dating", "премиум", "24 часа", "Kairo", "match", "отношения"],
  authors: [{ name: "Kairo" }],
  creator: "Kairo",
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: siteUrl,
    siteName: "Kairo",
    title: "Kairo — Мэтч живёт 24 часа",
    description:
      "Премиальное приложение для знакомств. У каждого мэтча — 24 часа, чтобы зажечь диалог.",
    images: [
      {
        url: "/brand/ttm-logo-full.png",
        width: 1200,
        height: 630,
        alt: "Kairo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kairo — Мэтч живёт 24 часа",
    description:
      "Премиальное приложение для знакомств. У каждого мэтча — 24 часа, чтобы зажечь диалог.",
    images: ["/brand/ttm-logo-full.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Kairo",
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
  },
}

/** Same as baseMetadata, with the default title and description in the visitor's language. */
export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = pageMetadataFor("site", await requestLocale())
  return {
    ...baseMetadata,
    title: { default: title, template: "%s · Kairo" },
    description,
    openGraph: { ...baseMetadata.openGraph, title, description },
    twitter: { ...baseMetadata.twitter, title, description },
  }
}

export const viewport: Viewport = {
  themeColor: "#0b0a16",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Pinch-zoom stays available on the website (accessibility); the app and the installed PWA
  // turn it off in the inline script below, where it would break the native feel.
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Read locale from middleware-forwarded header (set from ttm-locale cookie)
  const headersList = await headers()
  const localeHeader = headersList.get("x-locale")
  const lang: Locale = localeHeader && isLocale(localeHeader) ? localeHeader : DEFAULT_LOCALE

  return (
    <html lang={lang} suppressHydrationWarning className="bg-transparent" data-lv="1">
      <head>
        <meta name="color-scheme" content="light dark" />
        {/* Kairo typeface: the two subsets almost every screen needs (others load on demand). */}
        <link rel="preload" href="/fonts/onest/onest-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/onest/onest-cyrillic-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{var d=document.documentElement;if(/TTMApp/.test(navigator.userAgent||"")||navigator.standalone===true||(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)){d.setAttribute("data-ttm-app","1");var m=document.querySelector(\'meta[name="viewport"]\');if(m&&!/user-scalable/.test(m.content))m.setAttribute("content",m.content+", maximum-scale=1, user-scalable=no")}}catch(e){}})();',
          }}
        />
        {/* iPhone home-screen app: the viewport comes out shorter than the screen and iOS leaves the
            bottom strip undrawn; --kr-ios-gap (that difference) stops pages and the dock from
            adding the home-indicator inset a second time. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{if(navigator.standalone!==true)return;var d=document.documentElement;d.setAttribute("data-ios-pwa","1");var m=function(){var l=window.matchMedia("(orientation: landscape)").matches,s=window.screen,h=l?Math.min(s.width,s.height):Math.max(s.width,s.height),g=h-window.innerHeight;d.style.setProperty("--kr-ios-gap",(g>0&&g<120?g:0)+"px")};m();window.addEventListener("resize",m);window.addEventListener("orientationchange",m);window.addEventListener("pageshow",m);if(window.visualViewport)window.visualViewport.addEventListener("resize",m)}catch(e){}})();',
          }}
        />
        {/* The page language's texts: a separate file the browser caches (its name changes with the
            texts), read by I18nProvider before hydration — not inlined into every page. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src={getLocaleScriptPath(lang)} />
        <ThemeScript />
        {/* Must run after the apple status-bar meta is in <head> (Next renders metadata above). */}
        <script dangerouslySetInnerHTML={{ __html: lvThemeInitScript }} />
        <AdSenseScript />
      </head>
      <body
        className={`${fontBody.variable} ${fontDisplay.variable} ${fontLandingBody.variable} font-sans antialiased ttm-root ttm-brand-universe`}
      >
        <ThemeProvider>
          <AppModeSync />
          <AndroidBackHandler />
          <Suspense fallback={null}>
            <NavHistoryTracker />
          </Suspense>
          <LvThemeSync />
          <I18nProvider initialLocale={lang}>
            <QueryProvider>
              <AchievementProvider>
                <ServiceWorkerRegister />
                <PushSubscriptionBootstrap />
                <NativePushBootstrap />
                <SiteBackground />
                <MobileScreenTransition>
                  <div className="relative z-0 min-h-screen">{children}</div>
                </MobileScreenTransition>
                <FloatingChrome />
                <ConnectionGuard />
                <Toaster position="top-center" richColors closeButton />
              </AchievementProvider>
            </QueryProvider>
          </I18nProvider>
        </ThemeProvider>
        {process.env.NODE_ENV === "production" && (
          <>
            {/* Vercel's analytics scripts exist only on Vercel; elsewhere (Render) they are two 404s per page. */}
            {process.env.VERCEL === "1" && (
              <>
                <Analytics />
                <SpeedInsights />
              </>
            )}
          </>
        )}
      </body>
    </html>
  )
}
