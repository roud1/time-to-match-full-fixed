import { Suspense } from "react"
import dynamic from "next/dynamic"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

const AppShell = dynamic(() => import("@/client/components/app/app-shell").then((m) => m.AppShell), {
  ssr: true,
  loading: () => (
    <div className="min-h-screen flex items-center justify-center bg-transparent">
      <p className="text-muted-foreground font-light text-sm">…</p>
    </div>
  ),
})

export function generateMetadata() {
  return localizedPageMetadata("feed")
}

export default function AppPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-transparent">
          <p className="text-muted-foreground font-light">…</p>
        </div>
      }
    >
      <AppShell />
    </Suspense>
  )
}
