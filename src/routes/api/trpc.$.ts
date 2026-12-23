import { createFileRoute } from '@tanstack/react-router'
import { getDb } from '@/server/db/client'
import { createTrpcHandler } from '@/server/trpc/handler'

const handleTrpc = createTrpcHandler(getDb)
const handle = ({ request }: { request: Request }) => handleTrpc(request)

export const Route = createFileRoute('/api/trpc/$')({
  server: { handlers: { GET: handle, POST: handle } },
})
