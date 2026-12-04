/** Language file for the page's first render: `/i18n/<locale>.<content-hash>.js` (see messages-server.ts). */
import { isLocale } from "@/client/lib/i18n/config"
import { allLocaleScriptFiles, getLocaleScript } from "@/client/lib/i18n/messages-server"

// Current files are generated at build time and served as static files.
export const dynamic = "force-static"
export function generateStaticParams() {
  return allLocaleScriptFiles().map((file) => ({ file }))
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const m = /^([a-z]{2})\.([0-9a-f]{12})\.js$/.exec(file)
  if (!m || !isLocale(m[1])) return new Response("Not found", { status: 404 })
  const { body, version } = getLocaleScript(m[1])
  // A page from before a deploy may still ask for an older hash: give it the current texts, but do
  // not let that answer be cached as if it were that older version.
  const current = version === m[2]
  return new Response(body, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": current ? "public, max-age=31536000, immutable" : "no-store",
    },
  })
}
