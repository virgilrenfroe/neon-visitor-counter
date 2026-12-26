import { createHmac } from "node:crypto";

/**
 * Visitor code: first 16 hex characters of HMAC-SHA256(salt, ip + "|" + userAgent).
 * The IP and User-Agent are used in memory only and never stored.
 *
 * @param {string} salt hex-encoded salt for the current 30-day period
 * @param {string} ip client IP address (in memory only)
 * @param {string} userAgent client User-Agent (in memory only)
 * @returns {string} 16-character hex visitor code
 */
export function visitorCode(salt, ip, userAgent) {
  return createHmac("sha256", salt)
    .update(`${ip || ""}|${userAgent || ""}`)
    .digest("hex")
    .slice(0, 16);
}
