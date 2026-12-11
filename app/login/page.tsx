import { LoginPageExperience } from "@/client/components/auth/login-page-experience"
import { AuthShell } from "@/client/components/auth-shell"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("login")
}

export default function LoginPage() {
  return (
    <AuthShell>
      <LoginPageExperience />
    </AuthShell>
  )
}
