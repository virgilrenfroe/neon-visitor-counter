-- neon-visitor-counter schema
-- Stores no IP addresses, no cookies, and no full User-Agent strings.

CREATE TABLE IF NOT EXISTS hits (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  day date NOT NULL,
  site text NOT NULL DEFAULT 'default',
  path text NOT NULL,
  ref_origin text,
  device text,
  browser text,
  country text,
  visitor_code text NOT NULL,
  salt_period int NOT NULL,
  is_bot boolean NOT NULL DEFAULT false,
  is_datacenter boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS hits_day_idx ON hits (day);
CREATE INDEX IF NOT EXISTS hits_salt_period_visitor_code_idx ON hits (salt_period, visitor_code);

CREATE TABLE IF NOT EXISTS salts (
  period int PRIMARY KEY,
  started_on date NOT NULL,
  salt text NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_summary (
  day date NOT NULL,
  site text NOT NULL,
  path text NOT NULL,
  views int NOT NULL,
  human_views int NOT NULL,
  PRIMARY KEY (day, site, path)
);
