import assert from "node:assert/strict";
import test from "node:test";

import { readJsonObject, rejectUnsafeMutation } from "../lib/http.ts";

test("mutation guard rejects cross-origin requests", async () => {
  const response = rejectUnsafeMutation(new Request("https://example.test/api/bookings", {
    method: "POST",
    headers: { origin: "https://attacker.test", "content-type": "application/json" },
    body: "{}",
  }), true);
  assert.equal(response?.status, 403);
  assert.deepEqual(await response?.json(), { error: "Cross-site request rejected" });
});

test("mutation guard rejects cross-site fetch metadata", () => {
  const response = rejectUnsafeMutation(new Request("https://example.test/api/bookings", {
    method: "DELETE",
    headers: { "sec-fetch-site": "cross-site" },
  }));
  assert.equal(response?.status, 403);
});

test("JSON mutations require the correct content type", () => {
  const response = rejectUnsafeMutation(new Request("https://example.test/api/bookings", {
    method: "POST",
    headers: { origin: "https://example.test", "content-type": "text/plain" },
    body: "{}",
  }), true);
  assert.equal(response?.status, 415);
});

test("mutation guard rejects oversized declared bodies", () => {
  const response = rejectUnsafeMutation(new Request("https://example.test/api/bookings", {
    method: "POST",
    headers: { origin: "https://example.test", "content-type": "application/json", "content-length": "9000" },
    body: "{}",
  }), true);
  assert.equal(response?.status, 413);
});

test("JSON reader accepts objects and rejects arrays, malformed JSON, and oversized bodies", async () => {
  const valid = await readJsonObject(new Request("https://example.test", { method: "POST", body: '{"room":"101"}' }));
  assert.deepEqual(valid, { room: "101" });
  assert.equal(await readJsonObject(new Request("https://example.test", { method: "POST", body: "[]" })), null);
  assert.equal(await readJsonObject(new Request("https://example.test", { method: "POST", body: "{" })), null);
  assert.equal(await readJsonObject(new Request("https://example.test", { method: "POST", body: `{"x":"${"a".repeat(8200)}"}` })), null);
});
