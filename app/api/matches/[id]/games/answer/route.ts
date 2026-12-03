/** Thin Next.js entry — logic in @/api/handlers */

export const runtime = "nodejs"

export { OPTIONS, postAnswer as POST } from "@/api/handlers/matches/[id]/games/handler"
