#!/usr/bin/env node
/**
 * Builds the app's local web folder (www/) before `npx cap add/sync android`.
 * The app loads the hosted site; www/ only holds the Kairo screen shown while it starts and when
 * there is no internet / the server is down (capacitor.config.js → server.errorPath). It is the
 * same page the site serves as /offline.html, with the hosted address written in.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const mobile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const repo = path.join(mobile, "..")
const www = path.join(mobile, "www")
const appUrl = (process.env.APP_URL || "https://time-to-match-web.onrender.com").replace(/\/+$/, "")
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(appUrl)) {
  console.error(`prepare-web: APP_URL must be an https origin, got "${appUrl}"`)
  process.exit(1)
}

fs.rmSync(www, { recursive: true, force: true })
fs.mkdirSync(www, { recursive: true })

const page = fs
  .readFileSync(path.join(repo, "public", "offline.html"), "utf8")
  .replace("<!--KAIRO_APP_URL-->", `<script>window.KAIRO_APP_URL = ${JSON.stringify(appUrl)}</script>`)
if (!page.includes("window.KAIRO_APP_URL =")) {
  console.error("prepare-web: public/offline.html lost its <!--KAIRO_APP_URL--> marker")
  process.exit(1)
}
fs.writeFileSync(path.join(www, "index.html"), page)
fs.writeFileSync(path.join(www, "error.html"), page)

// Assets the page references by absolute path (same layout as public/).
const assets = [
  "kairo/kairo-logo.webp",
  "fonts/manrope/manrope-cyrillic-wght-normal.woff2",
  "fonts/manrope/manrope-latin-wght-normal.woff2",
  "fonts/manrope/manrope-latin-ext-wght-normal.woff2",
]
for (const rel of assets) {
  const to = path.join(www, rel)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(path.join(repo, "public", rel), to)
}
console.log(`prepare-web: www/ ready for ${appUrl}`)
