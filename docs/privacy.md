# Privacy design

neon-visitor-counter is **cookieless**. It does not store IP addresses, and it is
**designed with privacy in mind**. It does not claim to be "GDPR compliant", and
it does not claim that the data it keeps is "anonymous" or that there is "no
personal data". Whether your use needs a cookie banner, a privacy notice or a
legal basis depends on your site and your jurisdiction — check your own legal
obligations.

## What happens on a page view

1. The browser snippet sends `{ path, referrer, site }`. The path has its query
   string and hash removed; the referrer is reduced to its origin.
2. The endpoint reads the IP address and User-Agent from the request itself and
   keeps them **in memory only**.
3. A visitor code is computed as the first 16 hex characters of
   `HMAC-SHA256(salt, ip + "|" + userAgent)`, where the salt is random and valid
   for the current 30-day period.
4. The IP and the User-Agent are then dropped. Only small labels are stored:
   browser family, device class, country code (if the platform supplies it),
   the cleaned path, the referrer origin, and two boolean flags (bot, datacenter).

## What is never stored, logged or returned

- Raw IP addresses
- Full User-Agent strings
- Cookies, localStorage, sessionStorage, fingerprinting signals beyond IP + UA

## Retention

- Visitor codes and hit rows: **30 days**. Older hits are folded into
  `daily_summary`, which holds counts only, and then deleted.
- Salts: one salt per 30-day period. When the period rolls over, a new random
  salt is created and the previous salt row is deleted, so codes cannot be
  linked across periods.
- `daily_summary` (counts only): **180 days**, then deleted.

## Limits

- A 30-day unique count can slightly overcount people who return across a salt
  rotation, because they receive a new visitor code in the new period.
- Bots that pretend to be browsers can be counted as human; a short ASN list of
  major hosting networks marks likely datacenter traffic.
- A per-minute rate limit and per-isolate counters are best-effort shields.

## User signals

The snippet does nothing on `file://` pages and skips sending when
`navigator.globalPrivacyControl` is true or `navigator.doNotTrack` is `"1"`.
