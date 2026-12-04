/** "anna@gmail.com" → "a***@gmail.com": logs must not hold users' addresses. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@")
  return domain ? `${user.slice(0, 1)}***@${domain}` : "***"
}
