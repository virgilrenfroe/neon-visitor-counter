/**
 * User-Agent classification. Only the resulting small labels are stored:
 * is_bot, is_datacenter, browser family and device class.
 */

// Trimmed from the MIT-licensed monperrus/crawler-user-agents list.
// See THIRD_PARTY.md for the credit.
export const BOT_SUBSTRINGS = [
  "googlebot", "google-inspectiontool", "bingbot", "bingpreview", "msnbot",
  "adidxbot", "yandexbot", "yandeximages", "duckduckbot", "baiduspider",
  "sogou", "exabot", "slurp", "yahoo!", "applebot", "petalbot", "mj12bot",
  "dotbot", "ahrefsbot", "semrushbot", "seznambot", "seznam",
  "facebookexternalhit", "facebot", "twitterbot", "linkedinbot",
  "pinterestbot", "whatsapp", "slackbot", "slack-imgproxy", "discordbot",
  "telegrambot", "skypeuripreview", "embedly", "quora link preview",
  "gptbot", "oai-searchbot", "chatgpt-user", "claudebot", "claude-web",
  "anthropic-ai", "ccbot", "bytespider", "amazonbot", "perplexitybot",
  "cohere-ai", "youbot", "diffbot", "ia_archiver", "archive.org_bot",
  "curl/", "wget/", "python-requests", "python-urllib", "aiohttp",
  "httpx", "go-http-client", "java/", "okhttp", "apache-httpclient",
  "axios/", "node-fetch", "undici", "libwww-perl", "lwp-trivial",
  "httpclient", "postmanruntime", "insomnia", "scrapy", "headlesschrome",
  "phantomjs", "puppeteer", "playwright", "selenium", "guzzlehttp",
  "headless", "bot", "crawler", "spider", "crawling"
];

// A small list of major cloud / hosting networks, by ASN. If a request comes
// from one of these, it is likely a script or proxy rather than a person.
// Kept short and factual on purpose.
export const DATACENTER_ASNS = new Set([
  13335,  // Cloudflare
  16509,  // Amazon
  14618,  // Amazon
  15169,  // Google
  8075,   // Microsoft
  14061,  // DigitalOcean
  63949,  // Linode / Akamai
  24940,  // Hetzner
  16276,  // OVH
  20473,  // Vultr / Choopa
  132203, // Tencent
  45102,  // Alibaba Cloud
  31898,  // Oracle Cloud
  36352,  // ColoCrossing
  35916,  // Multacom
  46606   // Unified Layer
]);

/**
 * @param {string} userAgent
 * @returns {boolean}
 */
export function isBot(userAgent) {
  if (typeof userAgent !== "string" || userAgent.trim() === "") return true;
  const ua = userAgent.toLowerCase();
  for (const needle of BOT_SUBSTRINGS) {
    if (ua.includes(needle)) return true;
  }
  return false;
}

/**
 * @param {string} userAgent
 * @returns {string} "Chrome" | "Edge" | "Firefox" | "Safari" | "Opera" | "Other"
 */
export function browserFamily(userAgent) {
  if (isBot(userAgent)) return "bot";
  const ua = String(userAgent);
  if (/Edge\//i.test(ua) || /Edg\//i.test(ua)) return "Edge";
  if (/OPR\/|Opera/i.test(ua)) return "Opera";
  if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) return "Firefox";
  if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) return "Chrome";
  if (/Safari\//i.test(ua)) return "Safari";
  return "Other";
}

/**
 * @param {string} userAgent
 * @returns {string} "bot" | "mobile" | "tablet" | "desktop"
 */
export function deviceClass(userAgent) {
  if (isBot(userAgent)) return "bot";
  const ua = String(userAgent);
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|Android/i.test(ua)) return "mobile";
  return "desktop";
}

/**
 * @param {number|string|undefined|null} asn
 * @returns {boolean}
 */
export function isDatacenterAsn(asn) {
  if (asn === undefined || asn === null) return false;
  const n = Number(asn);
  return Number.isFinite(n) && DATACENTER_ASNS.has(n);
}
