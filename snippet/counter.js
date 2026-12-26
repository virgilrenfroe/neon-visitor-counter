/*! neon-visitor-counter snippet — cookieless, no storage, no cookies. MIT. */
(function () {
  "use strict";
  var s = document.currentScript;
  if (!s) return;
  // Do nothing on local files.
  if (location.protocol === "file:") return;
  // Respect user privacy signals.
  if (navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
  var endpoint = s.getAttribute("data-endpoint");
  if (!endpoint) return;
  var site = s.getAttribute("data-site") || "default";

  var path = location.pathname || "/";
  var referrer = "";
  try {
    if (document.referrer) {
      var r = new URL(document.referrer);
      if (r.protocol === "http:" || r.protocol === "https:") referrer = r.origin;
    }
  } catch (e) {}

  var body = JSON.stringify({ path: path, referrer: referrer, site: site });

  if (typeof fetch === "function") {
    fetch(endpoint, {
      method: "POST",
      body: body,
      keepalive: true,
      credentials: "omit",
      headers: { "Content-Type": "text/plain;charset=UTF-8" }
    }).catch(function () {});
  } else if (navigator.sendBeacon) {
    navigator.sendBeacon(endpoint, new Blob([body], { type: "text/plain" }));
  }
})();
