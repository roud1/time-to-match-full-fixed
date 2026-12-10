#!/usr/bin/env node
/**
 * Demo/test data: creates fake profiles so the Discover feed is not empty and
 * "likes" can be tested. Runs only when SEED_DEMO_PROFILES=1 (otherwise exits 0).
 * Idempotent: safe to run on every deploy.
 *
 *  - 20 demo users (emails *@demo.timetomatch.local, cannot log in), each with a bio, interests,
 *    a dating goal and a "little touch" answer (the chapters of the story card)
 *  - 6 more (Ukraine) once their own portraits demo-21 … demo-26 are in public/demo/people
 *  - the first 4 demo users have already liked every real user, with "what caught my eye",
 *    so liking them back should produce a match and a "someone liked you" entry
 *  - everything here is shown to admins only (profile.demo; server/matching/repository.ts)
 *
 * Remove everything later:  DELETE FROM users WHERE email LIKE '%@demo.timetomatch.local';
 */
import bcrypt from "bcryptjs"
import crypto from "node:crypto"
import postgres from "postgres"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

if (process.env.SEED_DEMO_PROFILES !== "1") {
  console.log("seed-demo: SEED_DEMO_PROFILES is not 1 — skipping")
  process.exit(0)
}
const url = process.env.DATABASE_URL
if (!url) {
  console.error("seed-demo: DATABASE_URL is not set")
  process.exit(1)
}

const DOMAIN = "demo.timetomatch.local"
// European test profiles (owner's market). Odd numbers are women, even numbers men, matching the
// portraits in public/demo/people. Bios are in English so they read fine in every app language.
const DEMO = [
  { n: "Anna", g: "female", age: 24, city: "Berlin", bio: "Coffee, long walks and good books. Looking for someone up for spontaneous trips.", pu: "serious", pf: "Sunday mornings at the flea market with a thermos of coffee", i: [12, 4, 5, 18] },
  { n: "Lukas", g: "male", age: 28, city: "Munich", bio: "Software developer. I cook pasta and spend weekends in the mountains.", pu: "serious", pf: "The smell of basil and a pot of pasta for six", i: [7, 5, 3, 24] },
  { n: "Camille", g: "female", age: 26, city: "Paris", bio: "Designer. Exhibitions, vinyl and warm evenings on the balcony.", pu: "flirt", pf: "Vinyl crackle before the first song", i: [10, 2, 18, 21] },
  { n: "Marco", g: "male", age: 30, city: "Milan", bio: "Building my own business. Morning runs and a good film in the evening.", pu: "serious", pf: "The first kilometre of a morning run, when the city is still asleep", i: [26, 1, 24, 14] },
  { n: "Lucía", g: "female", age: 22, city: "Madrid", bio: "Student, yoga every morning and dreaming of seeing the ocean.", pu: "friendship", pf: "Sunrise yoga on a rooftop", i: [15, 5, 13, 23] },
  { n: "Jakub", g: "male", age: 33, city: "Warsaw", bio: "I photograph cities, make playlists and look for company for concerts.", pu: "flirt", pf: "A city at blue hour through a 35 mm lens", i: [18, 2, 5, 25] },
  { n: "Sofia", g: "female", age: 29, city: "Rome", bio: "I work in theatre. Wine and conversations until sunrise.", pu: "serious", pf: "The quiet second before the curtain goes up", i: [21, 20, 4, 10] },
  { n: "Tom", g: "male", age: 27, city: "Amsterdam", bio: "Surfing in summer, snowboarding in winter. Not afraid of waves?", pu: "flirt", pf: "Cold water, warm wetsuit, one more wave", i: [22, 3, 5, 9] },
  { n: "Elena", g: "female", age: 31, city: "Vienna", bio: "Doctor with a sense of humour. Running, cooking and good series.", pu: "serious", pf: "A long run and then pancakes, no guilt", i: [26, 7, 1, 16] },
  { n: "Pablo", g: "male", age: 25, city: "Barcelona", bio: "Musician. I play guitar and write songs for the people I love.", pu: "flirt", pf: "Writing a song on the back of a train ticket", i: [2, 8, 6, 12] },
  { n: "Zofia", g: "female", age: 23, city: "Kraków", bio: "Fitness coach. Active weekends and warm seas.", pu: "friendship", pf: "Sea salt on my skin after a swim", i: [17, 13, 5, 3] },
  { n: "Julien", g: "male", age: 34, city: "Lyon", bio: "Engineer. Road trips across Europe and lots of podcasts.", pu: "serious", pf: "A road with no plan and a good podcast", i: [14, 25, 5, 11] },
  { n: "Emma", g: "female", age: 25, city: "Hamburg", bio: "Marketing by day, nature and sunsets at the weekend.", pu: "serious", pf: "Sunsets from the same bench every Friday", i: [9, 4, 12, 19] },
  { n: "Matteo", g: "male", age: 26, city: "Florence", bio: "Architect. I cycle everywhere and collect records.", pu: "flirt", pf: "Finding a record I've been hunting for years", i: [10, 18, 3, 6] },
  { n: "Chloé", g: "female", age: 27, city: "Brussels", bio: "I write for a living, love stand-up and know every good café in town.", pu: "serious", pf: "A café where they know my order", i: [4, 16, 20, 1] },
  { n: "Jonas", g: "male", age: 29, city: "Zurich", bio: "Climbing coach. Mountains, hiking and a campfire with a guitar.", pu: "serious", pf: "A campfire, a guitar and nobody checking their phone", i: [3, 9, 22, 8] },
  { n: "Inês", g: "female", age: 24, city: "Lisbon", bio: "Photographer. The sea, travel and last-minute weekend trips.", pu: "flirt", pf: "Last-minute tickets to somewhere with a sea", i: [5, 2, 13, 15] },
  { n: "Tomasz", g: "male", age: 31, city: "Wrocław", bio: "Developer and board-game fan. Skiing in winter, lakes in summer.", pu: "friendship", pf: "Board games until 2 a.m. and arguing about the rules", i: [24, 7, 11, 9] },
  { n: "Alice", g: "female", age: 28, city: "Prague", bio: "Working in tech, learning Spanish and dreaming of Barcelona.", pu: "serious", pf: "Learning a new Spanish word every morning", i: [26, 5, 17, 21] },
  { n: "Luca", g: "male", age: 32, city: "Bologna", bio: "Chef. I cook for friends and love markets and wine.", pu: "serious", pf: "Market at 7 a.m., dinner for friends at 8 p.m.", i: [16, 20, 1, 12] },
]

// More test profiles (Ukraine). Each is created only once its own portrait is in public/demo/people
// (demo-21.jpg …): a test profile never borrows another one's face.
const DEMO_EXTRA = [
  { n: "Oksana", g: "female", age: 26, city: "Kyiv", bio: "Product designer. Podil walks, film photography and too many plants.", pu: "serious", pf: "The first warm evening of spring on the Dnipro embankment", i: [18, 10, 13, 12] },
  { n: "Danylo", g: "male", age: 28, city: "Lviv", bio: "Engineer who escapes to the Carpathians every weekend. Makes very good coffee.", pu: "serious", pf: "Sunrise on Hoverla and coffee from a thermos", i: [13, 12, 3, 5] },
  { n: "Marta", g: "female", age: 24, city: "Odesa", bio: "Marine biology student. Swims until October and reads on the beach.", pu: "friendship", pf: "Courtyards of Moldavanka at golden hour", i: [13, 4, 9, 22] },
  { n: "Ostap", g: "male", age: 31, city: "Kyiv", bio: "Cook in a small bistro. Jazz on Thursdays, running on Sundays.", pu: "flirt", pf: "Borscht like my grandma's — still learning", i: [7, 2, 26, 20] },
  { n: "Iryna", g: "female", age: 29, city: "Kharkiv", bio: "Teacher, volunteer and board-game queen. Looking for someone kind.", pu: "serious", pf: "Hot tea and a long game night with friends", i: [16, 6, 4, 1] },
  { n: "Taras", g: "male", age: 27, city: "Dnipro", bio: "Cycling, podcasts and a startup in the evenings. Bad at small talk, good at long talks.", pu: "serious", pf: "A night ride along the river with an empty road ahead", i: [24, 25, 3, 11] },
]

// Photos of the test profiles: public/demo/people/demo-<N>.(jpg|jpeg|png|webp), extra ones demo-<N>-2, demo-<N>-3.
// Only AI-generated faces of non-existent people (or people who agreed) belong there — see README.md in that folder.
const PEOPLE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "demo", "people")
const PHOTO_EXT = ["webp", "jpg", "jpeg", "png"]

function demoPhotos(n) {
  const found = []
  for (const suffix of ["", "-2", "-3"]) {
    for (const ext of PHOTO_EXT) {
      const file = `demo-${n}${suffix}.${ext}`
      if (fs.existsSync(path.join(PEOPLE_DIR, file))) {
        found.push(`/demo/people/${file}`)
        break
      }
    }
  }
  return found.length > 0 ? found : [`/demo/avatar-${n}.svg`]
}

function birthdateForAge(age, idx) {
  const d = new Date()
  d.setFullYear(d.getFullYear() - age)
  d.setMonth((idx * 5) % 12)
  d.setDate(1 + ((idx * 7) % 27))
  return d.toISOString().slice(0, 10)
}

const sql = postgres(url, { max: 1, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require" })
try {
  const hash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 8) // random, never known
  const ids = []
  const all = [...DEMO, ...DEMO_EXTRA]
  let skipped = 0
  for (let idx = 0; idx < all.length; idx++) {
    const p = all[idx]
    const email = `demo${idx + 1}@${DOMAIN}`
    const photos = demoPhotos(idx + 1)
    if (idx >= DEMO.length && photos[0].endsWith(".svg")) {
      skipped++
      continue
    }
    const birthdate = birthdateForAge(p.age, idx)
    const profile = {
      gender: p.g,
      birthdate,
      bio: p.bio,
      customCity: p.city,
      photoUrl: photos[0],
      photoUrls: photos,
      // The story card's chapters: the "little touch" answer and the dating goal.
      promptFavorite: p.pf,
      purpose: p.pu,
      demo: true,
    }
    const [row] = await sql`
      INSERT INTO users (email, password_hash, name, profile, gender, bio, birth_date,
                         location_city, purpose, email_verified, photo_verified, is_active,
                         profile_expires_at, last_active_at)
      VALUES (${email}, ${hash}, ${p.n}, ${sql.json(profile)}, ${p.g}, ${p.bio}, ${birthdate},
              ${p.city}, ${p.pu}, true, false, true,
              now() + interval '30 days', now())
      ON CONFLICT (email_normalized) DO UPDATE SET
        name = EXCLUDED.name, profile = EXCLUDED.profile, gender = EXCLUDED.gender,
        bio = EXCLUDED.bio, location_city = EXCLUDED.location_city, purpose = EXCLUDED.purpose,
        is_active = true, is_blocked = false,
        -- Test profiles are never photo-verified (no fabricated verification badges).
        photo_verified = false,
        profile_expires_at = now() + interval '30 days', last_active_at = now()
      RETURNING id
    `
    ids.push(row.id)
    for (const interestId of p.i) {
      await sql`
        INSERT INTO user_interests (user_id, interest_id)
        SELECT ${row.id}, id FROM interests WHERE id = ${interestId}
        ON CONFLICT DO NOTHING
      `
    }
  }

  // Incoming likes from the first 4 demo users to every real user, each with "what caught my eye"
  // (an interest they share, else the first photo, plus a short note) — so the likes screen and the
  // first lines of a chat can be checked. Shown to admins only, like everything from test profiles.
  const NOTES = [
    "Also a coffee person? I know a place.",
    "Your first photo made me smile.",
    "Tell me about your favourite trip?",
    "We would get along, I think.",
  ]
  const real = await sql`SELECT id FROM users WHERE email_normalized NOT LIKE ${"%@" + DOMAIN}`
  let likes = 0
  for (const r of real) {
    for (let k = 0; k < Math.min(4, ids.length); k++) {
      const demoId = ids[k]
      const [shared] = await sql`
        SELECT i.name FROM user_interests a
        JOIN user_interests b ON b.interest_id = a.interest_id AND b.user_id = ${r.id}
        JOIN interests i ON i.id = a.interest_id
        WHERE a.user_id = ${demoId}
        ORDER BY i.id LIMIT 1
      `
      const reason = shared
        ? { kind: "interest", interest: shared.name, note: NOTES[k] }
        : { kind: "photo", photo: 0, note: NOTES[k] }
      const res = await sql`
        INSERT INTO likes (from_user, to_user, is_match, is_frozen, is_expired, reason)
        SELECT ${demoId}, ${r.id}, false, false, false, ${sql.json(reason)}
        WHERE NOT EXISTS (
          SELECT 1 FROM likes WHERE from_user = ${r.id} AND to_user = ${demoId}
        )
        ON CONFLICT (from_user, to_user) DO UPDATE SET reason = COALESCE(likes.reason, EXCLUDED.reason)
        RETURNING 1
      `
      likes += res.length
    }
  }
  if (process.env.AUTO_VERIFY_EMAIL === "1" && !process.env.RESEND_API_KEY) {
    const verified = await sql`UPDATE users SET email_verified = true WHERE email_verified IS NOT TRUE RETURNING 1`
    console.log(`seed-demo: auto-verified ${verified.length} existing account(s) (AUTO_VERIFY_EMAIL=1, no RESEND_API_KEY)`)
  }
  console.log(
    `seed-demo: ${ids.length} demo profiles ready (${skipped} waiting for their portrait), ${real.length} real user(s), ${likes} incoming like(s) with a reason`
  )
} finally {
  await sql.end()
}
