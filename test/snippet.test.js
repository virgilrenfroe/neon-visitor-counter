import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const snippetPath = path.join(here, "..", "snippet", "counter.js");

test("snippet source sets no cookies and uses no storage", async () => {
  const src = await readFile(snippetPath, "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  for (const forbidden of ["document.cookie", "localStorage", "sessionStorage", "indexedDB"]) {
    assert.ok(!code.includes(forbidden), `snippet must not reference ${forbidden}`);
  }
  assert.ok(code.includes("file:"), "must skip file:// pages");
  assert.ok(code.includes("globalPrivacyControl"), "must respect GPC");
  assert.ok(code.includes("doNotTrack"), "must respect DNT");
  assert.ok(code.includes('"omit"') || code.includes("'omit'"), "must use credentials: omit");
  assert.ok(code.includes("keepalive"), "must use keepalive fetch");
  assert.ok(code.includes("sendBeacon"), "must fall back to sendBeacon");
});

test("snippet sends only path and referrer origin, with no cookies", async () => {
  const src = await readFile(snippetPath, "utf8");
  const calls = [];
  const sandbox = {
    location: { protocol: "https:", pathname: "/lesson/one", hash: "#part", search: "?token=abc" },
    document: {
      currentScript: { getAttribute: (name) => (name === "data-endpoint" ? "https://counter.example/collect" : null) },
      referrer: "https://search.example/results?q=secret"
    },
    navigator: {},
    window: {},
    URL,
    JSON,
    Blob: class {},
    fetch: (url, options) => {
      calls.push({ url, options });
      return Promise.resolve({});
    }
  };
  sandbox.navigator.sendBeacon = () => true;
  vm.runInNewContext(src, sandbox);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://counter.example/collect");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.keepalive, true);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.path, "/lesson/one");
  assert.ok(!body.path.includes("?"));
  assert.ok(!JSON.stringify(body).includes("#"));
  assert.equal(body.referrer, "https://search.example");
});

test("snippet does nothing on file:// pages, with GPC, or with DNT", async () => {
  const src = await readFile(snippetPath, "utf8");
  const scenarios = [
    { location: { protocol: "file:", pathname: "/x" }, navigator: {}, window: {} },
    { location: { protocol: "https:", pathname: "/x" }, navigator: { globalPrivacyControl: true }, window: {} },
    { location: { protocol: "https:", pathname: "/x" }, navigator: { doNotTrack: "1" }, window: {} }
  ];
  for (const scenario of scenarios) {
    let called = 0;
    const sandbox = {
      ...scenario,
      document: {
        currentScript: { getAttribute: () => "https://counter.example/collect" },
        referrer: ""
      },
      URL,
      JSON,
      fetch: () => {
        called++;
        return Promise.resolve({});
      }
    };
    vm.runInNewContext(src, sandbox);
    assert.equal(called, 0);
  }
});
