/** Link to the "new password" page for a reset token (sent by email or handed over by an admin). */
export function buildResetUrl(token: string, request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim()
  let base = configured && /^https?:\/\//.test(configured) ? configured : ""
  if (!base) {
    const url = new URL(request.url)
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "")
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || url.host
    base = `${proto}://${host}`
  }
  return `${base.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`
}
