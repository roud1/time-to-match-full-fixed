import { RegisterPageExperience } from "@/client/components/auth/register-page-experience"
import { AuthShell } from "@/client/components/auth-shell"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("register")
}

export default function RegisterPage() {
  return (
    <AuthShell>
      <RegisterPageExperience />
    </AuthShell>
  )
}
