/* global self, Response, fetch */
// Network only: this worker caches nothing, so after a deploy the player always gets the new app.
// It answers a page load that cannot reach the network with a short notice, and never touches /v1/ (API, sign-in, vouchers).
const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PhirSe</title>
<body>
<h1>You are offline</h1>
<p>Connect to the internet and try again.</p>
<p lang="hi">इंटरनेट से जुड़कर फिर से कोशिश करें।</p>
</body>
</html>`;

self.addEventListener('fetch', (event) => {
  const { pathname } = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || pathname.startsWith('/v1/')) return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});
