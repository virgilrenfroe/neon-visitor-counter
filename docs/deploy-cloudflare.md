# Deploying the Cloudflare Worker

1. Install the CLI: `npm install -g wrangler` and log in with `wrangler login`.
2. Create a Neon project and copy its connection string. Run the schema:
   `DATABASE_URL='postgresql://...' node scripts/migrate.js`.
3. Copy `wrangler.toml.example` to `wrangler.toml` and set `ALLOWED_ORIGINS`
   to the origins of the sites that may send hits.
4. Add the secrets:
   - `wrangler secret put DATABASE_URL`
   - `wrangler secret put STATS_TOKEN`
5. Deploy: `wrangler deploy`.
6. Add the snippet to each page:

   ```html
   <script src="https://YOUR-WORKER.example/snippet/counter.js"
           data-endpoint="https://YOUR-WORKER.example/collect"
           data-site="my-site"
           defer></script>
   ```

   Serve `snippet/counter.js` from your own site or a static host, and point
   `data-endpoint` at the Worker's `/collect` route. Example:
   `examples/static-site/index.html`.

7. Open `https://YOUR-WORKER.example/dashboard` and paste the stats token.

## Salt rotation and purge

- The 30-day salt rotation happens automatically on the first hit of a new
  period: a new random salt is created and the old salt row is deleted.
- The daily Cron Trigger (`[triggers] crons` in `wrangler.toml.example`) folds
  hits older than 30 days into `daily_summary` and deletes them, then deletes
  `daily_summary` rows older than 180 days.
- If cron is not set up, `/collect` also runs the purge opportunistically at
  most once an hour.
