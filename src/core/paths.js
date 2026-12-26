/**
 * Path and referrer cleaning. Keeps only what is safe and useful to store.
 */

const MAX_PATH_LENGTH = 512;

/**
 * Reduce an input URL or path to a clean pathname:
 * query strings and hashes are dropped, absolute URLs become their pathname.
 *
 * @param {unknown} input
 * @returns {string} a path starting with "/"
 */
export function cleanPath(input) {
  if (typeof input !== "string") return "/";
  let value = input.trim();
  if (value === "") return "/";

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      value = new URL(value).pathname;
    } catch {
      return "/";
    }
  }

  // Drop query string and hash.
  value = value.split("#")[0].split("?")[0];
  // Remove control characters and backslashes.
  value = value.replace(/[\u0000-\u001f\u007f\\]/g, "");
  if (!value.startsWith("/")) value = "/" + value;
  if (value.length > MAX_PATH_LENGTH) value = value.slice(0, MAX_PATH_LENGTH);
  return value;
}

/**
 * Reduce a referrer to its origin (scheme://host[:port]).
 * Returns null for missing or non-http(s) referrers.
 *
 * @param {unknown} referrer
 * @returns {string|null}
 */
export function refOrigin(referrer) {
  if (typeof referrer !== "string" || referrer.trim() === "") return null;
  try {
    const url = new URL(referrer.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Clean a site label (data-site). Lowercase letters, digits, dash, underscore.
 *
 * @param {unknown} site
 * @returns {string}
 */
export function cleanSite(site) {
  if (typeof site !== "string") return "default";
  const cleaned = site.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 64);
  return cleaned || "default";
}
