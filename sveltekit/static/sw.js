const CACHE_NAME = 'edutrack-public-v1';
const PUBLIC_ASSETS = [
	'/offline.html',
	'/manifest.webmanifest',
	'/favicon.svg',
	'/icons/edutrack-192.png',
	'/icons/edutrack-512.png'
];

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith('edutrack-public-') && key !== CACHE_NAME)
						.map((key) => caches.delete(key))
				)
			)
			.then(() => self.clients.claim())
	);
});

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PUBLIC_ASSETS)));
});

self.addEventListener('message', (event) => {
	if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin) return;

	if (request.mode === 'navigate') {
		event.respondWith(
			fetch(request).catch(async () => (await caches.match('/offline.html')) ?? Response.error())
		);
		return;
	}

	if (!PUBLIC_ASSETS.includes(url.pathname)) return;
	event.respondWith(
		caches.match(request).then((cached) => {
			if (cached) return cached;
			return fetch(request).then(async (response) => {
				if (response.ok && response.type === 'basic') {
					const cache = await caches.open(CACHE_NAME);
					await cache.put(request, response.clone());
				}
				return response;
			});
		})
	);
});

self.addEventListener('push', (event) => {
	let payload = { title: 'EduTrack ERP', body: 'You have a new notification.', url: '/notifications' };
	try {
		if (event.data) {
			const parsed = event.data.json();
			payload = {
				title: parsed.title || payload.title,
				body: parsed.body || payload.body,
				url: parsed.url || payload.url
			};
		}
	} catch {
		// keep defaults for non-JSON payloads
	}
	event.waitUntil(
		self.registration.showNotification(payload.title, {
			body: payload.body,
			icon: '/favicon.svg',
			badge: '/favicon.svg',
			data: { url: payload.url }
		})
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const requestedUrl = (event.notification.data && event.notification.data.url) || '/notifications';
	let target = '/notifications';
	try {
		const url = new URL(requestedUrl, self.location.origin);
		if (url.origin === self.location.origin) target = `${url.pathname}${url.search}${url.hash}`;
	} catch {
		// Invalid notification destinations fall back to the notification center.
	}
	event.waitUntil(
		self.clients
			.matchAll({ type: 'window', includeUncontrolled: true })
			.then((clients) => {
				for (const client of clients) {
					if ('focus' in client) {
						client.focus();
						if ('navigate' in client) client.navigate(target);
						return;
					}
				}
				if (self.clients.openWindow) return self.clients.openWindow(target);
			})
			.catch(() => undefined)
	);
});
