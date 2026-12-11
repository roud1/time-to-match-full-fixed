import { ForgotPasswordForm } from "@/client/components/forgot-password-form"
import { AuthShell } from "@/client/components/auth-shell"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("forgotPassword")
}

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotPasswordForm />
    </AuthShell>
  )
}
