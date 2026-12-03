/** Thin Next.js entry — logic in @/api/handlers */

export const runtime = "nodejs"

export { OPTIONS, postEnd as POST } from "@/api/handlers/matches/[id]/games/handler"
