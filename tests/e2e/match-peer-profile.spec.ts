import { test, expect, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * A match's profile (opened from the chat) shows what the person filled in: the match list carries
 * their city, about text, interests, photos and the newest message. Before, the chat-side profile
 * was built with an empty bio, no interests, one photo and "—" as the city.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Match peer profile @db", () => {
  test("the match list carries the peer's city, about text, interests, photos and last message", async () => {
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const ua = await registerUserViaApi(a, createTestUser("mp-a"))
    const ub = await registerUserViaApi(b, createTestUser("mp-b"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET bio = 'Люблю джаз и горы', gender = 'female', location_city = 'Berlin' WHERE id = ${ub.id}`
      await sql`INSERT INTO user_interests (user_id, interest_id) SELECT ${ub.id}, id FROM interests ORDER BY id LIMIT 3`
      await b.put("/api/user/profile", {
        data: { profile: { photoUrls: ["/demo/people/demo-3.jpg", "/demo/people/demo-5.jpg"] } },
      })
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      await b.post(`/api/matches/${mb}/message`, { data: { text: "Привет! Как дела?" } })

      const match = ((await (await a.get("/api/matches")).json()) as {
        matches: {
          peerCity?: string | null
          peerBio?: string | null
          peerGender?: string | null
          peerInterests?: string[]
          peerPhotos?: string[]
          lastMessageText?: string | null
        }[]
      }).matches[0]
      expect(match.peerCity).toBe("Berlin")
      expect(match.peerBio).toBe("Люблю джаз и горы")
      expect(match.peerGender).toBe("female")
      expect(match.peerInterests?.length).toBe(3)
      expect(match.peerPhotos?.length).toBe(2)
      expect(match.lastMessageText).toBe("Привет! Как дела?")
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`
      await sql.end()
      await a.dispose()
      await b.dispose()
    }
  })
})
