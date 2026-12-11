import { BlindDatePage } from "@/client/components/blind-date/blind-date-page"
import { localizedPageMetadata } from "@/server/i18n/page-metadata"

export function generateMetadata() {
  return localizedPageMetadata("blindDate")
}

export default function Page() {
  return <BlindDatePage />
}
