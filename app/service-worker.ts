import { defaultCache } from "@/lib/service-worker/cache"

// The project compiles with the DOM lib, which has no service worker event types,
// so declare only what this file uses instead of adding the conflicting webworker lib.
interface ExtendableEventLike extends Event {
  waitUntil(promise: Promise<unknown>): void
}

interface FetchEventLike extends ExtendableEventLike {
  request: Request
  respondWith(response: Promise<Response | undefined> | Response): void
}

interface MessageEventLike extends ExtendableEventLike {
  data: { type?: string } | null
}

interface PushEventLike extends ExtendableEventLike {
  data: { text(): string } | null
}

interface ServiceWorkerScopeLike {
  registration: ServiceWorkerRegistration
  skipWaiting(): Promise<void>
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEventLike) => void): void
  addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void
  addEventListener(type: "message", listener: (event: MessageEventLike) => void): void
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void
}

declare const self: ServiceWorkerScopeLike

// Create a unique cache name for this deployment
const CACHE = `app-cache-${self.registration.scope}`

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => {
      return cache.addAll(defaultCache)
    }),
  )
})

self.addEventListener("activate", (event) => {
  // Clean up old caches
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE) {
            return caches.delete(key)
          }
        }),
      )
    }),
  )
})

self.addEventListener("fetch", (event) => {
  // Skip cross-origin requests
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() => {
        return caches.match("/offline")
      }),
    )
    return
  }

  // For other requests, try the network first, then the cache
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Don't cache responses with errors
        if (!response || response.status !== 200 || response.type !== "basic") {
          return response
        }

        // IMPORTANT: Clone the response. A response is a stream
        // and because we want the browser to consume the response
        // as well as the cache consuming the response, we need
        // to clone it so we have two streams.
        const responseToCache = response.clone()

        caches.open(CACHE).then((cache) => {
          cache.put(event.request, responseToCache)
        })

        return response
      })
      .catch(() => {
        return caches.match(event.request)
      }),
  )
})

// This allows the web app to trigger skipWaiting via
// registration.waiting.postMessage({type: 'SKIP_WAITING'})
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting()
  }
})

// Listen to push notifications
self.addEventListener("push", (event) => {
  if (!event.data) return

  const data = JSON.parse(event.data.text())

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.message,
      icon: "/icons/icon-192x192.png",
    }),
  )
})
