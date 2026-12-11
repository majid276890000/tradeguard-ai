const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

process.env.TELEGRAM_BOT_TOKEN = "auth-test-token";
process.env.SESSION_SECRET = "auth-test-secret";

const { verifyTelegramInitData, requireAuth } = require("../auth");

function signedInitData(overrides = {}) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 123456, first_name: "Test" }),
    ...overrides
  });

  const data = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secret = crypto.createHmac("sha256", "WebAppData")
    .update(process.env.TELEGRAM_BOT_TOKEN).digest();

  params.set("hash", crypto.createHmac("sha256", secret)
    .update(data).digest("hex"));

  return params.toString();
}

test("accepts valid Telegram authentication data", () => {
  assert.equal(verifyTelegramInitData(signedInitData()).telegramId, "123456");
});

test("rejects missing authentication data", () => {
  assert.throws(() => verifyTelegramInitData(""));
});

test("rejects modified Telegram data", () => {
  const data = new URLSearchParams(signedInitData());
  data.set("user", JSON.stringify({ id: 999999 }));
  assert.throws(() => verifyTelegramInitData(data.toString()));
});

test("rejects duplicate authentication fields", () => {
  const data = signedInitData() + "&auth_date=123";
  assert.throws(() => verifyTelegramInitData(data), /Duplicate/);
});

test("rejects expired Telegram authentication data", () => {
  const oldDate = String(Math.floor(Date.now() / 1000) - 90000);
  assert.throws(
    () => verifyTelegramInitData(signedInitData({ auth_date: oldDate })),
    /expired/
  );
});

test("rejects authentication dates too far in the future", () => {
  const future = String(Math.floor(Date.now() / 1000) + 120);
  assert.throws(
    () => verifyTelegramInitData(signedInitData({ auth_date: future })),
    /expired/
  );
});

test("rejects invalid Telegram user IDs", () => {
  const data = signedInitData({ user: JSON.stringify({ id: -1 }) });
  assert.throws(() => verifyTelegramInitData(data), /Invalid Telegram user/);
});

function runAuth(token) {
  const req = { headers: token ? { authorization: token } : {} };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  let nextCalled = false;
  requireAuth(req, res, () => { nextCalled = true; });
  return { req, res, nextCalled };
}

function makeToken(payload, options = {}) {
  return jwt.sign(payload, process.env.SESSION_SECRET, {
    issuer: "tradeguard-ai",
    audience: "tradeguard-ai",
    expiresIn: "1h",
    ...options
  });
}

test("accepts a valid session JWT", () => {
  const result = runAuth("Bearer " + makeToken({
    userId: "12", telegramId: "123456"
  }));
  assert.equal(result.nextCalled, true);
  assert.equal(result.req.userId, "12");
});

test("rejects missing session token", () => {
  assert.equal(runAuth(null).res.statusCode, 401);
});

test("rejects expired session JWT", () => {
  const token = makeToken(
    { userId: "12", telegramId: "123456" },
    { expiresIn: -1 }
  );
  assert.equal(runAuth("Bearer " + token).res.statusCode, 401);
});

test("rejects JWT with invalid identity claims", () => {
  const token = makeToken({ userId: "0", telegramId: "123456" });
  assert.equal(runAuth("Bearer " + token).res.statusCode, 401);
});

test("rejects JWT with wrong issuer", () => {
  const token = makeToken(
    { userId: "12", telegramId: "123456" },
    { issuer: "another-app" }
  );
  assert.equal(runAuth("Bearer " + token).res.statusCode, 401);
});
