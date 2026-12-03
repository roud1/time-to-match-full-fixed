/** Thin Next.js entry — logic in @/api/handlers */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export { OPTIONS, GET, POST } from "@/api/handlers/matches/[id]/games/handler"
