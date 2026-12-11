import { Suspense } from "react"
import { AuthShell } from "@/client/components/auth-shell"
import { WelcomeScreen } from "@/client/components/welcome-screen"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("welcome")
}

export default function WelcomePage() {
  return (
    <AuthShell>
      <Suspense
        fallback={
          <div className="ttm-brand-glass rounded-3xl p-8 w-full text-center text-muted-foreground font-light text-sm">
            …
          </div>
        }
      >
        <WelcomeScreen />
      </Suspense>
    </AuthShell>
  )
}
