import crypto from "node:crypto"
import bcrypt from "bcryptjs"
import { getDb } from "@/server/db"

/**
 * One test profile per admin, for checking the feed on the live site.
 *
 * It is marked as a test profile (`profile.demo` → the "Test profile" badge on the card) and as
 * admin-only (`profile.adminOnly`): Discover never shows it to ordinary users, so it cannot pose
 * as a real person or fake activity (server/matching/repository.ts). It cannot sign in (random
 * password hash) and uses an AI-generated portrait from public/demo/people.
 */

const DOMAIN = "demo.timetomatch.local"
/** demo-N: odd N are women, even N are men (public/demo/people/README.md). */
const PHOTO_FEMALE = "/demo/people/demo-1.jpg"
const PHOTO_MALE = "/demo/people/demo-2.jpg"

export type AdminTestProfile = { id: string; name: string; gender: "female" | "male"; city: string | null }

export function adminTestProfileEmail(adminId: string): string {
  return `kairo-test-${adminId.replace(/[^a-f0-9]/gi, "").slice(0, 12).toLowerCase()}@${DOMAIN}`
}

function birthdateForAge(age: number): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - age)
  d.setMonth(4)
  d.setDate(12)
  return d.toISOString().slice(0, 10)
}

/** Creates (or refreshes) the admin's test profile near the admin and makes it show up again. */
export async function upsertAdminTestProfile(adminId: string): Promise<AdminTestProfile | null> {
  const db = getDb()
  if (!db) return null

  const [admin] = await db<
    { gender: string | null; latitude: number | null; longitude: number | null; location_city: string | null; location_country: string | null }[]
  >`SELECT gender, latitude, longitude, location_city, location_country FROM users WHERE id = ${adminId}`
  if (!admin) return null

  // The opposite gender of the admin (the feed's default), women when unknown.
  const gender: "female" | "male" = admin.gender === "female" ? "male" : "female"
  const name = gender === "female" ? "Ева" : "Марк"
  const photo = gender === "female" ? PHOTO_FEMALE : PHOTO_MALE
  const birthdate = birthdateForAge(26)
  const bio = "Тестовая анкета Kairo — её видят только администраторы."
  const city = admin.location_city
  // About 1.5 km from the admin, so distance filters keep it.
  const lat = admin.latitude != null ? admin.latitude + 0.012 : null
  const lng = admin.longitude != null ? admin.longitude + 0.008 : null
  const profile = {
    gender,
    birthdate,
    bio,
    customCity: city ?? undefined,
    photoUrl: photo,
    photoUrls: [photo],
    demo: true,
    adminOnly: true,
  }
  const email = adminTestProfileEmail(adminId)
  // Random, never known: the account cannot be signed into.
  const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 8)

  const [row] = await db<{ id: string }[]>`
    INSERT INTO users (email, password_hash, name, profile, gender, bio, birth_date,
                       location_city, location_country, latitude, longitude,
                       email_verified, photo_verified, is_active, profile_expires_at, last_active_at)
    VALUES (${email}, ${passwordHash}, ${name}, ${db.json(profile)}, ${gender}, ${bio}, ${birthdate},
            ${city}, ${admin.location_country}, ${lat}, ${lng},
            true, false, true, now() + interval '30 days', now())
    ON CONFLICT (email_normalized) DO UPDATE SET
      name = EXCLUDED.name, profile = EXCLUDED.profile, gender = EXCLUDED.gender, bio = EXCLUDED.bio,
      birth_date = EXCLUDED.birth_date, location_city = EXCLUDED.location_city,
      location_country = EXCLUDED.location_country, latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude, is_active = true, is_blocked = false, photo_verified = false,
      profile_expires_at = now() + interval '30 days', last_active_at = now()
    RETURNING id
  `
  if (!row) return null

  // Shown again even if the admin already swiped it.
  await db`DELETE FROM discover_passes WHERE from_user = ${adminId} AND to_user = ${row.id}`
  await db`DELETE FROM likes WHERE from_user = ${adminId} AND to_user = ${row.id} AND is_match = false`

  return { id: row.id, name, gender, city }
}

/** Removes the admin's test profile (likes, passes and photos go with it via cascades). */
export async function deleteAdminTestProfile(adminId: string): Promise<boolean> {
  const db = getDb()
  if (!db) return false
  const rows = await db`DELETE FROM users WHERE email_normalized = ${adminTestProfileEmail(adminId)} RETURNING id`
  return rows.length > 0
}
