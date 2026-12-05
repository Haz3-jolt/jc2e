/* John Company: service worker (written by web/scripts/build_static.mjs: the version and the file list are filled in at build time).
 * - install: download every file of the app and the art into a versioned cache (the two rulebook PDFs are the exception: they are cached the first time they are opened).
 * - fetch: cache first. A new version installs in the background and WAITS: it takes over on the next launch, or when the player taps Reload in the "Update ready" toast (SKIP_WAITING).
 * - activate: delete the caches of older versions. Nothing here ever talks to a server other than the one the app came from. */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const CACHE = 'jc-app-' + VERSION
const RUNTIME = 'jc-runtime-v1' // the rulebook PDFs: kept across versions
const INDEX = new URL('index.html', self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const todo = PRECACHE.slice()
    const worker = async () => {
      for (let u = todo.pop(); u !== undefined; u = todo.pop()) {
        const res = await fetch(new Request(u, { cache: 'reload' }))
        if (!res.ok) throw new Error('precache ' + u + ' ' + res.status)
        await cache.put(u, res)
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('jc-app-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

async function rulebook(url) {
  const rc = await caches.open(RUNTIME)
  const key = url.origin + url.pathname
  const hit = await rc.match(key, { ignoreVary: true })
  if (hit) return hit
  try {
    const res = await fetch(key)
    if (res.ok) await rc.put(key, res.clone())
    return res
  } catch {
    return new Response('This rulebook PDF has not been saved on this device yet: open it once while you are online.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return
  event.respondWith((async () => {
    if (url.pathname.endsWith('.pdf')) return rulebook(url)
    const cache = await caches.open(CACHE)
    if (req.mode === 'navigate') return (await cache.match(INDEX, { ignoreVary: true })) || fetch(req)
    return (await cache.match(req, { ignoreVary: true })) || fetch(req)
  })())
})
