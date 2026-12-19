import { createHash, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, relative, sep } from 'node:path'

/**
 * The page of the game (the `vite build --mode multi` output), served by
 * the game server itself, on the same origin as the WebSocket.
 *
 * Every file is read once, at start-up, into memory. A request can only
 * get one of these files: it never reaches the disk, so there is no path
 * to sanitize and nothing added later is ever served. The container's
 * read-only filesystem is not touched again.
 */
export interface Site {
  /** Answer a GET or HEAD for a file of the page; `false` when there is no such file. */
  serve(req: IncomingMessage, res: ServerResponse, path: string): boolean
  readonly fileCount: number
}

export interface SiteOptions {
  /**
   * `https://flip7.example.org`: the only address the page may open its
   * WebSocket to. `null` in development (same origin only).
   */
  readonly publicOrigin: string | null
}

interface SiteFile {
  readonly body: Buffer
  readonly etag: string
  readonly headers: Readonly<Record<string, string>>
  /** An HTML page: its security policy is written for each response. */
  readonly html: boolean
}

/** Served types. A file of any other kind in the build is left out. */
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.pdf': 'application/pdf',
}

/** Vite puts a hash of the content in every file name under assets/: they never change. */
const IMMUTABLE = 'public, max-age=31536000, immutable'
/** Everything else (index.html, the service worker, the manifest...) is checked again on each use. */
const REVALIDATE = 'no-cache'

/** Sent with every file. */
const COMMON_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
} as const

/** Read the page from `dir`. Throws when it has no index.html: better than starting without a page. */
export function loadSite(dir: string, options: SiteOptions): Site {
  const files = new Map<string, SiteFile>()
  const csp = contentSecurityPolicy(dir, options.publicOrigin)

  for (const absolute of walk(dir)) {
    const type = TYPES[extname(absolute).toLowerCase()]
    if (type === undefined) continue
    const path = `/${relative(dir, absolute).split(sep).join('/')}`
    const body = readFileSync(absolute)
    const html = type.startsWith('text/html')
    files.set(path, {
      body,
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`,
      headers: {
        ...COMMON_HEADERS,
        'content-type': type,
        'cache-control': path.startsWith('/assets/') ? IMMUTABLE : REVALIDATE,
        ...(html ? { 'x-frame-options': 'DENY' } : {}),
      },
      html,
    })
  }

  return {
    fileCount: files.size,
    serve(req, res, path) {
      const file = files.get(path === '/' ? '/index.html' : decoded(path))
      if (file === undefined) return false
      if (file.html) {
        // A new nonce each time (see contentSecurityPolicy), so no tag and
        // never "not modified": a page kept by the browser, with the script
        // Cloudflare put in it, would get the policy of another response.
        // It is a couple of kilobytes.
        res.writeHead(200, {
          ...file.headers,
          'content-security-policy': csp(randomBytes(16).toString('base64')),
          'content-length': String(file.body.length),
        })
        res.end(req.method === 'HEAD' ? undefined : file.body)
        return true
      }
      const headers = { ...file.headers, etag: file.etag }
      if (matches(req.headers['if-none-match'], file.etag)) {
        res.writeHead(304, headers)
        res.end()
        return true
      }
      res.writeHead(200, { ...headers, 'content-length': String(file.body.length) })
      res.end(req.method === 'HEAD' ? undefined : file.body)
      return true
    },
  }
}

/**
 * Only our own files run, and the page may only talk to the game server
 * (its WebSocket address is listed: browsers have not always counted
 * `wss:` as 'self').
 *
 * The inline script of index.html (the theme, set before the first paint)
 * is allowed by its hash. The nonce is for Cloudflare, in front of the
 * server: it inserts an inline script of its own into HTML pages (bot
 * detection), and puts on it the nonce it reads in this header. The page
 * never uses it. Styles allow inline attributes: Vue writes some into the
 * elements it inserts as HTML. Fonts and images also come as `data:`
 * addresses: Vite puts the smallest ones inside the CSS.
 *
 * Returns the policy for a given nonce.
 */
function contentSecurityPolicy(
  dir: string,
  publicOrigin: string | null,
): (nonce: string) => string {
  let index: string
  try {
    index = readFileSync(join(dir, 'index.html'), 'utf8')
  } catch {
    throw new Error(`STATIC_DIR must hold the built page, with its index.html (${dir}).`)
  }
  // The browser hashes the script as it reads it: line breaks are LF by then.
  const page = index.replace(/\r\n?/g, '\n')
  const inlineScripts = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  const hashes = inlineScripts.map(
    ([, code]) =>
      `'sha256-${createHash('sha256')
        .update(code ?? '')
        .digest('base64')}'`,
  )
  const socket = publicOrigin === null ? '' : ` ${publicOrigin.replace(/^http/, 'ws')}`
  return (nonce) =>
    [
      "default-src 'self'",
      `script-src 'self'${hashes.map((h) => ` ${h}`).join('')} 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self' data:",
      `connect-src 'self'${socket}`,
      "manifest-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ')
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const absolute = join(dir, entry.name)
    if (entry.isDirectory()) return walk(absolute)
    return entry.isFile() ? [absolute] : []
  })
}

/** The path as the file name it stands for (`%20` → space); itself when malformed. */
function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** Does `If-None-Match` name this version? A proxy may have made the tag weak (`W/`). */
function matches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === etag || tag === '*')
}
