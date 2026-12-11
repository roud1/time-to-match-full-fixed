import { Suspense } from "react"
import { ResetPasswordForm } from "@/client/components/reset-password-form"
import { AuthShell } from "@/client/components/auth-shell"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("resetPassword")
}

export default function ResetPasswordPage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  )
}
