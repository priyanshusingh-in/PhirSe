// Serves the built app and forwards /v1/* to the API Worker, so the app and its API share one origin
// (the same as the Vite dev proxy). Nothing else happens here.
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  API: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/v1/')) return env.API.fetch(request);
    return env.ASSETS.fetch(request);
  },
};
