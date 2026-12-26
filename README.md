# neon-visitor-counter

Small-site owners and educators want to know whether people visit their pages,
but most counters set cookies, store IP addresses, or need a paid plan. This one
is a single script tag, a free Cloudflare Worker, and a free Neon Postgres
database. It counts page views and unique visitors without cookies and without
storing IP addresses.

Built by Virgil Renfroe by directing AI coding agents.

## How it works

```
browser (snippet/counter.js) -> Cloudflare Worker (/collect) -> Neon Postgres
                                     |
                            /stats, /dashboard
```

- The snippet sends `{ path, referrer, site }`. Path query strings and hashes
  are dropped; the referrer is reduced to its origin.
- The Worker reads the IP and User-Agent from the request, turns them into a
  salted, 16-hex-character visitor code, and drops them. Neither is stored,
  logged, or returned.
- Bot and datacenter traffic is flagged (by User-Agent and optionally by a
  small bundled ASN list) and excluded from the default view.
- Hits older than 30 days are folded into counts-only daily summaries; salts
  rotate every 30 days, so visitor codes cannot be linked across periods.

## Quick start

1. Create a Neon project and note its connection string.
2. Apply the schema:

   ```sh
   cp .env.example .env    # fill in DATABASE_URL, ALLOWED_ORIGINS, STATS_TOKEN
   node scripts/migrate.js
   ```

3. Deploy the Worker (see [docs/deploy-cloudflare.md](docs/deploy-cloudflare.md)):

   ```sh
   cp wrangler.toml.example wrangler.toml
   wrangler secret put DATABASE_URL
   wrangler secret put STATS_TOKEN
   wrangler deploy
   ```

4. Add the snippet to each page (see `examples/static-site/index.html`):

   ```html
   <script src="https://YOUR-SITE.example/snippet/counter.js"
           data-endpoint="https://YOUR-WORKER.example/collect"
           data-site="my-site"
           defer></script>
   ```

5. Open `https://YOUR-WORKER.example/dashboard` and paste the stats token.
   The default view is **humans** (bots and datacenter hits excluded).
   `?view=bots` and `?view=all` are optional.

To add the tag to every page automatically on publish, see
[docs/add-on-publish.md](docs/add-on-publish.md).

## Configuration

| Variable | Where | What it is |
| --- | --- | --- |
| `DATABASE_URL` | Worker secret / `.env` | Neon Postgres connection string |
| `ALLOWED_ORIGINS` | Worker variable / `.env` | Comma-separated origins allowed to POST `/collect` |
| `STATS_TOKEN` | Worker secret / `.env` | Bearer token for `GET /stats` |

Snippet tag attributes: `data-endpoint` (required), `data-site` (optional,
defaults to `default`).

## Files

- `snippet/counter.js` — dependency-free browser snippet (no cookies, no storage)
- `src/worker.js`, `wrangler.toml.example` — Cloudflare Worker endpoint
- `src/node-server.js` — optional Node.js adapter using the same core
- `src/dashboard.html` — small static dashboard (token kept in memory only)
- `src/core/` — shared hashing, bot checks, path cleaning, salt rotation, purge,
  and stats modules
- `schema.sql`, `scripts/migrate.js` — Neon schema and migration script
- `docs/` — deployment, privacy, and add-on-publish notes
- `test/` — tests that run in Node with an in-memory Postgres (pglite)

## Privacy design

- Cookieless: the snippet sets no cookies and uses no localStorage or
  sessionStorage.
- Does not store IP addresses and does not store full User-Agent strings.
- Visitor codes are kept at most 30 days. Salts rotate every 30 days and old
  salts are deleted.
- The default stats view is humans (bots filtered out).
- The snippet does nothing on `file://` pages and skips when
  `navigator.globalPrivacyControl` is true or `navigator.doNotTrack` is `"1"`.
- Designed with privacy in mind. This is not a claim of "GDPR compliant",
  "anonymous", or "no personal data" — site owners should check their own legal
  obligations. See [docs/privacy.md](docs/privacy.md).

## Limits

- A 30-day unique count can slightly overcount people who return across a salt
  rotation, because they get a new visitor code in the new period.
- Bots that pretend to be browsers can be counted as human. Major cloud ASNs
  are flagged as datacenter, but that list is short.
- Without a Cron Trigger, the 30-day purge still runs opportunistically from
  `/collect` at most once an hour, per isolate.
- Rate limiting is per-isolate and best-effort.

## Hosting costs

It is built to fit free tiers: Cloudflare Workers Free for the endpoint and
cron, and Neon Free for the database. A small site should stay well within both.
Check the current limits on each provider's pricing page before you rely on
them.

## Tests

```sh
npm install
npm test
```

Tests use `node --test` and an in-memory Postgres (`@electric-sql/pglite`); no
Neon account is needed.

## License

MIT — see `LICENSE`. Third-party credits are in `THIRD_PARTY.md`.
