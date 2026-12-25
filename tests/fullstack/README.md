# tests/fullstack

Disposable full-stack test harness: throwaway Docker Postgres, local API, production builds of both apps, a headless browser.

```sh
pnpm install          # here, after installing packages/shared and the three apps
pnpm test:fullstack:headless
```

`with-db.mjs` starts `postgres:16-alpine` in RAM and always removes it. `stack.mjs` then migrates and seeds it (platform closed, no pricing), creates a Super-Admin with a random password, builds the player and the dashboard, starts the API with `wrangler dev` and both builds with Vite's preview server on free ports, runs `smoke.mjs` and stops everything it started. `smoke.mjs` walks one customer loop: go live, owner sign-up and setup, OTP, a won round, sign-in from a redeem link and redeem. It then adds a city, lists the cafe, downloads a poster and QR code, browses the home page, consents at a second cafe and logs out. Last, with the platform closed, it deletes the player's data on `/privacy`. The round is played with the Space key; touch and the camera scan are not covered. A failure leaves a screenshot in `test-results/`.

The smoke check uses the installed Microsoft Edge, so nothing is downloaded. Set `BROWSER_CHANNEL=chrome` (or another Playwright channel) where Edge is not installed.

Docker can run here or on another machine. Postgres is published on `127.0.0.1` of the Docker host; when the current `docker context` (or `DOCKER_HOST`) is an `ssh://` one, `with-db.mjs` forwards the port over SSH with your SSH config and keys. Only the run's own `phirse_qa_*` project is created and removed.

`pnpm test:db` in `apps/api` uses `with-db.mjs` alone. The security, state-overlap and multi-viewport suites are not written yet: tasks `QA-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: section 10.
