/**
 * Google Play Payments policy: inside the Android app, digital subscriptions may only be sold
 * through Google Play Billing. The app is the hosted site in a WebView (its user agent carries
 * "TTMApp"), so web checkout (Stripe) is switched off for it: the app shows the same
 * "coming soon" state as a site without payments configured. The website itself is unaffected.
 */
export function isAndroidAppRequest(request: Request): boolean {
  return /\bTTMApp\//.test(request.headers.get("user-agent") ?? "")
}
