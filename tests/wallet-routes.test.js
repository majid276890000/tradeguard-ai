const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const { once } = require("node:events");

process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
process.env.SESSION_SECRET ||= "tradeguard-test-secret-only";
process.env.TELEGRAM_BOT_TOKEN ||= "test-token";

const { pool } = require("../db");
const { app, tronWeb } = require("../server");

const originalQuery = pool.query;
const originalConnect = pool.connect;
const originalVerify = tronWeb.trx.verifyMessage;
const originalVerifyV2 = tronWeb.trx.verifyMessageV2;

const challenges = new Map();
const wallets = new Map();
const secret = process.env.SESSION_SECRET;

let server;
let baseUrl;
let verifyAddress;
let verifyError;

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function makeAddress(fill = 0x11) {
  const payload = Buffer.concat([Buffer.from([0x41]), Buffer.alloc(20, fill)]);
  const first = crypto.createHash("sha256").update(payload).digest();
  const second = crypto.createHash("sha256").update(first).digest();
  const bytes = Buffer.concat([payload, second.subarray(0, 4)]);
  let value = BigInt("0x" + bytes.toString("hex"));
  let encoded = "";

  while (value > 0n) {
    encoded = alphabet[Number(value % 58n)] + encoded;
    value /= 58n;
  }

  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = "1" + encoded;
  }

  return encoded;
}

function token(userId) {
  return jwt.sign(
    { userId: String(userId), telegramId: String(userId + 1000) },
    secret,
    { expiresIn: "1h", issuer: "tradeguard-ai", audience: "tradeguard-ai" }
  );
}

function headers(userId) {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${token(userId)}`
  };
}

async function post(path, userId, body) {
  return fetch(baseUrl + path, {
    method: "POST",
    headers: headers(userId),
    body: JSON.stringify(body)
  });
}

function seedChallenge(userId, address, options = {}) {
  const id = crypto.randomUUID();
  challenges.set(id, {
    id,
    user_id: String(userId),
    wallet_address: address,
    message: "Test wallet challenge",
    expires_at: options.expiresAt || new Date(Date.now() + 300000),
    consumed_at: options.consumedAt || null
  });
  return id;
}

pool.query = async (sql, params = []) => {
  const query = sql.replace(/\s+/g, " ").trim();

  if (query.startsWith("INSERT INTO wallet_challenges")) {
    const [id, userId, address, message, expiresAt] = params;
    challenges.set(id, {
      id,
      user_id: String(userId),
      wallet_address: address,
      message,
      expires_at: expiresAt,
      consumed_at: null
    });
    return { rows: [], rowCount: 1 };
  }

  throw new Error("Unexpected pool SQL: " + query);
};

pool.connect = async () => ({
  async query(sql, params = []) {
    const query = sql.replace(/\s+/g, " ").trim();

    if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) {
      return { rows: [], rowCount: 0 };
    }

    if (query.startsWith("SELECT id, user_id, wallet_address")) {
      const challenge = challenges.get(params[0]);
      const callbackLookup = query.includes("WHERE id = $1 FOR UPDATE");
      const row = challenge && (
        callbackLookup || challenge.user_id === String(params[1])
      ) ? challenge : null;
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }

    if (query.startsWith("SELECT wallet_address FROM user_wallets")) {
      const wallet = wallets.get(String(params[0]));
      return {
        rows: wallet ? [{ wallet_address: wallet }] : [],
        rowCount: wallet ? 1 : 0
      };
    }

    if (query.startsWith("INSERT INTO user_wallets")) {
      wallets.set(String(params[0]), params[1]);
      return { rows: [], rowCount: 1 };
    }

    if (query.startsWith("UPDATE user_wallets")) {
      return { rows: [], rowCount: 1 };
    }

    if (query.startsWith("UPDATE wallet_challenges")) {
      const challenge = challenges.get(params[0]);
      const hasUserId = params.length > 1;
      if (
        !challenge ||
        (hasUserId && challenge.user_id !== String(params[1])) ||
        challenge.consumed_at
      ) {
        return { rows: [], rowCount: 0 };
      }
      challenge.consumed_at = new Date();
      return { rows: [], rowCount: 1 };
    }

    throw new Error("Unexpected transaction SQL: " + query);
  },
  release() {}
});

tronWeb.trx.verifyMessage = async (messageHex, signature, address, useTronHeader) => {
  if (verifyError) throw verifyError;
  return verifyAddress === address;
};

tronWeb.trx.verifyMessageV2 = async () => {
  if (verifyError) throw verifyError;
  return verifyAddress;
};

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  challenges.clear();
  wallets.clear();
  verifyAddress = null;
  verifyError = null;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  pool.query = originalQuery;
  pool.connect = originalConnect;
  tronWeb.trx.verifyMessage = originalVerify;
  tronWeb.trx.verifyMessageV2 = originalVerifyV2;
});


test("TronLink callback verifies and links a wallet without a session token", async () => {
  const address = makeAddress();
  const id = seedChallenge(1, address);
  verifyAddress = address;

  const response = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: id,
      code: 0,
      id: 2001871012,
      message: "success",
      signedData: "a".repeat(130)
    })
  });
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.verified, true);
  assert.equal(data.walletAddress, address);
  assert.equal(wallets.get("1"), address);
  assert.ok(challenges.get(id).consumed_at);
});

test("TronLink callback rejects missing id or message", async () => {
  const address = makeAddress();

  for (const payload of [
    { code: 0, message: "success", signedData: "a".repeat(130) },
    { code: 0, id: 2001871012, signedData: "a".repeat(130) }
  ]) {
    const challengeId = seedChallenge(1, address);
    const response = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actionId: challengeId, ...payload })
    });

    assert.equal(response.status, 400);
    assert.equal(wallets.has("1"), false);
  }
});

test("TronLink callback rejects failed codes and invalid signatures", async () => {
  const address = makeAddress();
  const failedId = seedChallenge(1, address);

  const failed = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: failedId,
      code: 1,
      id: 2001871012,
      message: "failed",
      signedData: "a".repeat(130)
    })
  });
  assert.equal(failed.status, 400);
  assert.equal(wallets.has("1"), false);

  const invalidId = seedChallenge(1, address);
  const invalid = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: invalidId,
      code: 0,
      id: 2001871012,
      message: "success",
      signedData: "invalid"
    })
  });
  assert.equal(invalid.status, 400);
  assert.equal(wallets.has("1"), false);
});

test("TronLink callback rejects expired challenges, mismatches and replay", async () => {
  const address = makeAddress();
  const expiredId = seedChallenge(1, address, {
    expiresAt: new Date(Date.now() - 1000)
  });

  const expired = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: expiredId,
      code: 0,
      id: 2001871012,
      message: "success",
      signedData: "a".repeat(130)
    })
  });
  assert.equal(expired.status, 410);

  const mismatchId = seedChallenge(1, address);
  verifyAddress = makeAddress(0x22);

  const mismatch = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: mismatchId,
      code: 0,
      id: 2001871012,
      message: "success",
      signedData: "a".repeat(130)
    })
  });
  assert.equal(mismatch.status, 403);
  assert.equal(wallets.has("1"), false);

  verifyAddress = address;
  const validId = seedChallenge(1, address);
  const payload = {
    actionId: validId,
    code: 0,
    id: 2001871012,
    message: "success",
    signedData: "a".repeat(130)
  };

  const first = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  assert.equal(first.status, 200);

  const replay = await fetch(baseUrl + "/api/wallet/tronlink-callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  assert.equal(replay.status, 409);
});

test("rejects unauthenticated and invalid wallet challenge requests", async () => {
  const unauthenticated = await fetch(baseUrl + "/api/wallet/challenge", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: makeAddress() })
  });
  assert.equal(unauthenticated.status, 401);

  const invalid = await post("/api/wallet/challenge", 1, {
    address: "TTestWalletAddress"
  });
  assert.equal(invalid.status, 400);
});

test("creates and stores a valid five-minute wallet challenge", async () => {
  const address = makeAddress();
  const response = await post("/api/wallet/challenge", 1, { address });
  const data = await response.json();

  assert.equal(response.status, 201);
  assert.ok(data.challengeId);
  assert.match(data.message, /TradeGuard AI wallet ownership verification/);

  const saved = challenges.get(data.challengeId);
  assert.equal(saved.user_id, "1");
  assert.equal(saved.wallet_address, address);

  const remaining = new Date(data.expiresAt).getTime() - Date.now();
  assert.ok(remaining > 290000 && remaining <= 300000);
});

test("rejects a challenge belonging to another account", async () => {
  const id = seedChallenge(1, makeAddress());
  const response = await post("/api/wallet/verify", 2, {
    challengeId: id,
    signature: "a".repeat(130)
  });
  assert.equal(response.status, 404);
});

test("rejects expired and already consumed challenges", async () => {
  const expired = seedChallenge(1, makeAddress(), {
    expiresAt: new Date(Date.now() - 1000)
  });
  const expiredResponse = await post("/api/wallet/verify", 1, {
    challengeId: expired,
    signature: "a".repeat(130)
  });
  assert.equal(expiredResponse.status, 410);

  const consumed = seedChallenge(1, makeAddress(), {
    consumedAt: new Date()
  });
  const consumedResponse = await post("/api/wallet/verify", 1, {
    challengeId: consumed,
    signature: "a".repeat(130)
  });
  assert.equal(consumedResponse.status, 409);
});

test("rejects failed signature verification and mismatched recovered address", async () => {
  const address = makeAddress();
  const failedId = seedChallenge(1, address);
  verifyError = new Error("Invalid signature");

  const failed = await post("/api/wallet/verify", 1, {
    challengeId: failedId,
    signature: "a".repeat(130)
  });
  assert.equal(failed.status, 400);

  verifyError = null;
  verifyAddress = makeAddress(0x22);
  const mismatchId = seedChallenge(1, address);

  const mismatch = await post("/api/wallet/verify", 1, {
    challengeId: mismatchId,
    signature: "a".repeat(130)
  });
  assert.equal(mismatch.status, 403);
});

test("links a verified wallet and rejects replay", async () => {
  const address = makeAddress();
  const id = seedChallenge(1, address);
  verifyAddress = address;

  const response = await post("/api/wallet/verify", 1, {
    challengeId: id,
    signature: "a".repeat(130)
  });

  assert.equal(response.status, 200);
  assert.equal(wallets.get("1"), address);
  assert.ok(challenges.get(id).consumed_at);

  const replay = await post("/api/wallet/verify", 1, {
    challengeId: id,
    signature: "a".repeat(130)
  });
  assert.equal(replay.status, 409);
});

test("does not replace a different wallet already linked to the account", async () => {
  const existingAddress = makeAddress(0x22);
  const requestedAddress = makeAddress(0x33);
  wallets.set("1", existingAddress);

  const id = seedChallenge(1, requestedAddress);
  verifyAddress = requestedAddress;

  const response = await post("/api/wallet/verify", 1, {
    challengeId: id,
    signature: "a".repeat(130)
  });

  assert.equal(response.status, 409);
  assert.equal(wallets.get("1"), existingAddress);
});
