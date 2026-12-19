// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createHttpHandler } from './http'
import { loadSite, type Site } from './site'

/** The theme script of the real index.html, inline in the page. */
const THEME = "document.documentElement.dataset.theme = 'dark'"
const INDEX = `<!doctype html><html><head><script>${THEME}</script>
<script id="vite-plugin-pwa:register-sw" src="/registerSW.js"></script></head>
<body><div id="app"></div><script type="module" src="/assets/index-AbC123.js"></script></body></html>`

let dir = ''
let server: Server | null = null
let port = 0

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'flip7-site-'))
  writeFileSync(join(dir, 'index.html'), INDEX)
  writeFileSync(join(dir, 'sw.js'), 'self.skipWaiting()')
  writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(join(dir, 'notes.md'), '# not part of the page')
  mkdirSync(join(dir, 'assets', 'cards'), { recursive: true })
  writeFileSync(join(dir, 'assets', 'index-AbC123.js'), 'console.log(7)')
  writeFileSync(join(dir, 'assets', 'cards', 'sept 7.webp'), 'RIFF')
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

afterEach(async () => {
  const running = server
  server = null
  if (running !== null) await new Promise((resolve) => running.close(resolve))
})

async function serve(site: Site | null): Promise<void> {
  server = createServer(createHttpHandler({ isDraining: () => false, site }))
  await new Promise<void>((resolve) => server!.listen(0, resolve))
  port = (server!.address() as AddressInfo).port
}

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

/** A raw request: the path goes out exactly as written (no `..` resolved on the way). */
function get(path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('loadSite', () => {
  it('serves the page at the root, with its security policy', async () => {
    await serve(loadSite(dir, { publicOrigin: 'https://flip7.example.org' }))

    const page = await get('/')

    expect(page.status).toBe(200)
    expect(page.body).toBe(INDEX)
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(page.headers['cache-control']).toBe('no-cache')
    expect(page.headers['x-content-type-options']).toBe('nosniff')
    expect(page.headers['x-frame-options']).toBe('DENY')
    const csp = String(page.headers['content-security-policy'])
    const hash = createHash('sha256').update(THEME).digest('base64')
    const nonce = /'nonce-([^']*)'/.exec(csp)?.[1] ?? ''
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}' 'nonce-${nonce}';`)
    expect(csp).toContain("connect-src 'self' wss://flip7.example.org;")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
  })

  it('hashes the inline script as the browser reads it, with LF line breaks', async () => {
    const windows = mkdtempSync(join(tmpdir(), 'flip7-site-crlf-'))
    try {
      writeFileSync(join(windows, 'index.html'), '<script>\r\nlet a = 1\r\n</script>')
      await serve(loadSite(windows, { publicOrigin: null }))

      const csp = String((await get('/')).headers['content-security-policy'])

      const hash = createHash('sha256').update('\nlet a = 1\n').digest('base64')
      expect(csp).toContain(`'sha256-${hash}'`)
    } finally {
      rmSync(windows, { recursive: true, force: true })
    }
  })

  it('keeps the WebSocket on the same origin when no public address is set', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    const csp = String((await get('/index.html')).headers['content-security-policy'])

    expect(csp).toContain("connect-src 'self';")
  })

  it('lets browsers keep the hashed files for good, and check the others again', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    const script = await get('/assets/index-AbC123.js')
    const worker = await get('/sw.js')

    expect(script.status).toBe(200)
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(script.headers['content-security-policy']).toBeUndefined()
    expect(worker.headers['cache-control']).toBe('no-cache')
  })

  it('answers "not modified" to a browser that has this version, even through a proxy', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))
    const first = await get('/sw.js')
    const etag = String(first.headers.etag)

    const again = await get('/sw.js', { 'if-none-match': etag })
    const weak = await get('/sw.js', { 'if-none-match': `"old", W/${etag}` })
    const changed = await get('/sw.js', { 'if-none-match': '"old"' })

    expect(again.status).toBe(304)
    expect(again.body).toBe('')
    expect(weak.status).toBe(304)
    expect(changed.status).toBe(200)
  })

  it('gives the page a new nonce each time, so it is always sent in full', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))
    const nonce = (reply: Reply) =>
      /'nonce-([^']*)'/.exec(String(reply.headers['content-security-policy']))?.[1]

    const first = await get('/')
    const second = await get('/index.html', { 'if-none-match': '*' })
    const head = await get('/', {}, 'HEAD')

    expect(first.headers.etag).toBeUndefined()
    expect(second.status).toBe(200)
    expect(second.body).toBe(INDEX)
    expect(nonce(second)).not.toBe(nonce(first))
    expect(head.body).toBe('')
    expect(head.headers['content-length']).toBe(String(Buffer.byteLength(INDEX)))
    expect(nonce(head)).not.toBe(nonce(first))
  })

  it('answers HEAD with the headers only', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    const head = await get('/logo.svg', {}, 'HEAD')

    expect(head.status).toBe(200)
    expect(head.headers['content-type']).toBe('image/svg+xml')
    expect(head.headers['content-length']).toBe('41')
    expect(head.body).toBe('')
  })

  it('finds a file whose name has to be encoded in the address', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    expect((await get('/assets/cards/sept%207.webp')).status).toBe(200)
  })

  it('serves nothing outside the page, nor files of a kind it does not serve', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    for (const path of [
      '/../package.json',
      '/assets/../../index.html',
      '/%2e%2e/%2e%2e/etc/passwd',
      '/notes.md',
      '/assets',
      '/%E0%A4%A',
    ]) {
      expect((await get(path)).status, path).toBe(404)
    }
    expect((await get('/', {}, 'POST')).status).toBe(404)
  })

  it('still answers the health checks', async () => {
    await serve(loadSite(dir, { publicOrigin: null }))

    expect((await get('/healthz')).status).toBe(200)
    expect((await get('/readyz')).status).toBe(200)
  })

  it('refuses to start from a folder without the built page', () => {
    expect(() => loadSite(join(dir, 'assets'), { publicOrigin: null })).toThrow(/index\.html/)
  })
})
