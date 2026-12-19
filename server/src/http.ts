import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Site } from './site'

export interface HttpOptions {
  /** True once the server is shutting down: it then stops taking new players. */
  readonly isDraining: () => boolean
  /** The page of the game, when this server serves it (`null`: only the routes below). */
  readonly site?: Site | null
}

const HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
} as const

/**
 * Plain HTTP routes, next to the WebSocket endpoint.
 *
 * - `GET /healthz` (liveness): 200 as long as the process runs, including
 *   while it finishes the games in progress before stopping. If it ever
 *   failed, the platform would kill the server and the games with it.
 * - `GET /readyz` (readiness): 200, then 503 as soon as the server starts
 *   shutting down, so new players are sent to the new version while the
 *   games already open carry on here.
 *
 * Both answer with a status code and an empty body: they are reachable
 * from the Internet, so they tell nothing about the server (no version,
 * no room count).
 *
 * Any other GET gets a file of the page, when this server serves it.
 */
export function createHttpHandler(options: HttpOptions) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const path = (req.url ?? '/').split('?')[0] ?? '/'
    const readable = req.method === 'GET' || req.method === 'HEAD'

    if (readable && path === '/healthz') return reply(res, 200)
    if (readable && path === '/readyz') return reply(res, options.isDraining() ? 503 : 200)
    if (readable && options.site?.serve(req, res, path) === true) return
    reply(res, 404)
  }
}

function reply(res: ServerResponse, status: number): void {
  res.writeHead(status, HEADERS)
  res.end()
}
