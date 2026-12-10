const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|me|ru|ua|de|app|link|ly)\b/i
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/
const PHONE_RE = /(?:\+?\d[\s().-]?){8,}/
const HANDLE_RE = /(?:^|\s)@[a-z0-9_.]{3,}|\b(?:telegram|whats\s?app|instagram|insta|snap(?:chat)?|viber|signal|tg)\b/i

/**
 * Links, e-mails, phone numbers or messenger handles in a text. Not allowed before a match
 * (blind-date messages, like notes): protects against spam, scams and sharing identity too early.
 * Shared by the server (which enforces it) and the app (which explains it before sending).
 */
export function containsContactDetails(text: string): boolean {
  return URL_RE.test(text) || EMAIL_RE.test(text) || PHONE_RE.test(text) || HANDLE_RE.test(text)
}
