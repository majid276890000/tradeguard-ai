const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const { once } = require("node:events");

process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
process.env.SESSION_SECRET ||= "tradeguard-test-secret-only";
process.env.TELEGRAM_BOT_TOKEN ||= "test-token";

const { pool } = require("../db");
const { app, tronAddressToHex } = require("../server");

const originalQuery = pool.query;
const originalConnect = pool.connect;
const originalFetch = global.fetch;
const originalOwner = process.env.OWNER_TELEGRAM_ID;
const originalApiKey = process.env.TRONGRID_API_KEY;
const originalTreasury = process.env.TRON_WALLET_ADDRESS;

const secret = process.env.SESSION_SECRET;
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const USDT_CONTRACT = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const TRANSFER_TOPIC =
  "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

let server;
let baseUrl;
let linkedWallet;
let insertError;
let insertedRows;
let adminPayment;
let adminWallet;
let adminPaymentStatus;
let adminReviewNote;
let transactionQueries = [];

function makeAddress(fill = 0x11) {
  const payload = Buffer.concat([
    Buffer.from([0x41]),
    Buffer.alloc(20, fill)
  ]);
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

function token(userId, telegramId = userId + 1000) {
  return jwt.sign(
    {
      userId: String(userId),
      telegramId: String(telegramId)
    },
    secret,
    {
      expiresIn: "1h",
      issuer: "tradeguard-ai",
      audience: "tradeguard-ai"
    }
  );
}

async function get(path, userId, telegramId) {
  return originalFetch(baseUrl + path, {
    headers: {
      authorization: `Bearer ${token(userId, telegramId)}`
    }
  });
}

async function post(path, userId, body, telegramId) {
  return originalFetch(baseUrl + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token(userId, telegramId)}`
    },
    body: JSON.stringify(body)
  });
}

function mockValidTronGrid(txid) {
  const senderHex = tronAddressToHex(makeAddress(0x22));
  const treasuryHex = tronAddressToHex(process.env.TRON_WALLET_ADDRESS);
  const recipientWord = treasuryHex.slice(2).padStart(64, "0");
  const senderWord = senderHex.slice(2).padStart(64, "0");

  const transaction = {
    txID: txid,
    ret: [{ contractRet: "SUCCESS" }],
    raw_data: {
      contract: [{
        type: "TriggerSmartContract",
        parameter: {
          value: {
            contract_address: "41" + USDT_CONTRACT,
            owner_address: senderHex,
            data: "a9059cbb" + recipientWord +
              (20000000n).toString(16).padStart(64, "0")
          }
        }
      }]
    }
  };

  const receipt = {
    id: txid,
    result: "SUCCESS",
    receipt: { result: "SUCCESS" },
    log: [{
      address: USDT_CONTRACT,
      topics: [TRANSFER_TOPIC, senderWord, recipientWord],
      data: (20000000n).toString(16).padStart(64, "0")
    }]
  };

  let calls = 0;
  global.fetch = async () => {
    calls++;
    return {
      ok: true,
      json: async () => calls === 1 ? transaction : receipt
    };
  };

  return {
    senderAddress: require("tronweb").TronWeb.address.fromHex(senderHex),
    calls: () => calls
  };
}

pool.query = async (sql, params = []) => {
  const query = sql.replace(/\s+/g, " ").trim();

  if (query.startsWith("SELECT wallet_address FROM user_wallets")) {
    return {
      rows: linkedWallet ? [{ wallet_address: linkedWallet }] : [],
      rowCount: linkedWallet ? 1 : 0
    };
  }

  if (query.startsWith("INSERT INTO payments")) {
    if (insertError) throw insertError;

    insertedRows++;
    return {
      rows: [{
        id: insertedRows,
        amount: "20.00",
        currency: "USDT",
        network: "TRC20",
        txid: params[1],
        status: "pending",
        created_at: new Date()
      }],
      rowCount: 1
    };
  }

  if (query.startsWith("SELECT id, user_id, status, txid, amount, currency, network FROM payments")) {
    return {
      rows: adminPayment && String(adminPayment.id) === String(params[0])
        ? [{ ...adminPayment, status: adminPaymentStatus }]
        : [],
      rowCount: adminPayment && String(adminPayment.id) === String(params[0]) ? 1 : 0
    };
  }

  if (query.startsWith("UPDATE payments") && query.includes("status = 'rejected'")) {
    if (!adminPayment || String(adminPayment.id) !== String(params[0]) ||
        adminPaymentStatus !== "pending") {
      return { rows: [], rowCount: 0 };
    }

    adminPaymentStatus = "rejected";
    adminReviewNote = params[2];
    return {
      rows: [{
        id: adminPayment.id,
        status: "rejected",
        reviewed_at: new Date(),
        review_note: adminReviewNote
      }],
      rowCount: 1
    };
  }

  if (query.startsWith("SELECT id FROM payments")) {
    const exists = adminPayment &&
      String(adminPayment.id) === String(params[0]);
    return { rows: exists ? [{ id: adminPayment.id }] : [], rowCount: exists ? 1 : 0 };
  }

  if (query.startsWith("SELECT p.id, p.user_id")) {
    return { rows: [], rowCount: 0 };
  }

  throw new Error("Unexpected payment test SQL: " + query);
};

pool.connect = async () => ({
  query: async (sql, params = []) => {
    const query = sql.replace(/\\s+/g, " ").trim();
    transactionQueries.push(query);

    if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) {
      return { rows: [], rowCount: 0 };
    }

    if (query.includes("FROM payments WHERE id = $1 FOR UPDATE")) {
      const exists = adminPayment &&
        String(adminPayment.id) === String(params[0]);
      return {
        rows: exists
          ? [{ ...adminPayment, status: adminPaymentStatus }]
          : [],
        rowCount: exists ? 1 : 0
      };
    }

    if (query.startsWith("SELECT wallet_address FROM user_wallets")) {
      return {
        rows: adminWallet ? [{ wallet_address: adminWallet }] : [],
        rowCount: adminWallet ? 1 : 0
      };
    }

    if (query.startsWith("SELECT id FROM users")) {
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }

    if (query.startsWith("SELECT GREATEST(")) {
      return { rows: [{ starts_at: new Date("2026-12-17T00:00:00.000Z") }], rowCount: 1 };
    }

    if (query.startsWith("INSERT INTO subscriptions")) {
      assert.match(query, /INTERVAL '90 days'/);
      return {
        rows: [{
          id: 501,
          starts_at: params[2],
          expires_at: new Date(new Date(params[2]).getTime() + 90 * 86400000)
        }],
        rowCount: 1
      };
    }

    if (query.startsWith("UPDATE payments") && query.includes("status = 'approved'")) {
      if (adminPaymentStatus !== "pending") return { rows: [], rowCount: 0 };
      adminPaymentStatus = "approved";
      return { rows: [], rowCount: 1 };
    }

    throw new Error("Unexpected transaction SQL: " + query);
  },
  release() {}
});

before(async () => {
  process.env.OWNER_TELEGRAM_ID = "999999";
  process.env.TRONGRID_API_KEY = "test-api-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  linkedWallet = null;
  insertError = null;
  insertedRows = 0;
  adminPayment = null;
  adminWallet = null;
  adminPaymentStatus = "pending";
  adminReviewNote = null;
  transactionQueries = [];
  global.fetch = async () => {
    throw new Error("Unexpected network request");
  };
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  pool.query = originalQuery;
  pool.connect = originalConnect;
  global.fetch = originalFetch;

  if (originalOwner === undefined) delete process.env.OWNER_TELEGRAM_ID;
  else process.env.OWNER_TELEGRAM_ID = originalOwner;

  if (originalApiKey === undefined) delete process.env.TRONGRID_API_KEY;
  else process.env.TRONGRID_API_KEY = originalApiKey;

  if (originalTreasury === undefined) delete process.env.TRON_WALLET_ADDRESS;
  else process.env.TRON_WALLET_ADDRESS = originalTreasury;
});

test("owner cannot submit a payment because the owner has lifetime access", async () => {
  const response = await post(
    "/api/payments",
    99,
    { txid: "a".repeat(64) },
    999999
  );

  const data = await response.json();

  assert.equal(response.status, 403);
  assert.equal(data.error, "Owner has lifetime access");
  assert.equal(insertedRows, 0);
});

test("payment submission requires a linked wallet", async () => {
  const response = await post("/api/payments", 1, {
    txid: "a".repeat(64)
  });

  const data = await response.json();

  assert.equal(response.status, 403);
  assert.match(data.error, /Verify and link your TRON wallet/);
  assert.equal(insertedRows, 0);
});

test("accepts an exact confirmed payment from the linked wallet", async () => {
  const txid = "b".repeat(64);
  const fixture = mockValidTronGrid(txid);
  linkedWallet = fixture.senderAddress;

  const response = await post("/api/payments", 1, { txid });
  const data = await response.json();

  assert.equal(response.status, 201);
  assert.equal(data.success, true);
  assert.equal(data.payment.txid, txid);
  assert.equal(data.payment.amount, "20.00");
  assert.equal(data.payment.currency, "USDT");
  assert.equal(data.payment.network, "TRC20");
  assert.equal(data.payment.status, "pending");
  assert.equal(fixture.calls(), 2);
  assert.equal(insertedRows, 1);
});

test("rejects a payment sent from a wallet different from the linked wallet", async () => {
  const txid = "c".repeat(64);
  const fixture = mockValidTronGrid(txid);
  linkedWallet = makeAddress(0x33);

  const response = await post("/api/payments", 1, { txid });
  const data = await response.json();

  assert.equal(response.status, 403);
  assert.match(data.error, /sender does not match/);
  assert.equal(fixture.calls(), 2);
  assert.equal(insertedRows, 0);
});

test("rejects duplicate transaction IDs", async () => {
  const txid = "d".repeat(64);
  const fixture = mockValidTronGrid(txid);
  linkedWallet = fixture.senderAddress;
  insertError = Object.assign(new Error("duplicate key"), {
    code: "23505"
  });

  const response = await post("/api/payments", 1, { txid });
  const data = await response.json();

  assert.equal(response.status, 409);
  assert.match(data.error, /already been submitted/);
  assert.equal(insertedRows, 0);
});


test("non-owner cannot access admin payment endpoints", async () => {
  const pending = await get("/api/admin/payments/pending", 1);
  const approve = await post("/api/admin/payments/1/approve", 1, {});
  const reject = await post("/api/admin/payments/1/reject", 1, {});

  assert.equal(pending.status, 403);
  assert.equal(approve.status, 403);
  assert.equal(reject.status, 403);
});

test("admin payment actions reject invalid payment IDs", async () => {
  const approve = await post(
    "/api/admin/payments/0/approve", 99, {}, 999999
  );
  const reject = await post(
    "/api/admin/payments/abc/reject", 99, {}, 999999
  );

  assert.equal(approve.status, 400);
  assert.equal(reject.status, 400);
});

test("owner approves a confirmed payment and activates a 90-day subscription", async () => {
  const txid = "e".repeat(64);
  const fixture = mockValidTronGrid(txid);

  adminPayment = {
    id: 7,
    user_id: 1,
    status: "pending",
    txid,
    amount: "20.00",
    currency: "USDT",
    network: "TRC20"
  };
  adminPaymentStatus = "pending";
  adminWallet = fixture.senderAddress;

  const response = await post(
    "/api/admin/payments/7/approve", 99, {}, 999999
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.subscription.id, 501);
  assert.equal(adminPaymentStatus, "approved");
  assert.equal(fixture.calls(), 2);
  assert.ok(transactionQueries.includes("COMMIT"));
  assert.ok(transactionQueries.some(q => q.startsWith("INSERT INTO subscriptions")));
});

test("owner rejects a pending payment and stores the review note", async () => {
  adminPayment = {
    id: 8,
    user_id: 1,
    status: "pending",
    txid: "f".repeat(64),
    amount: "20.00",
    currency: "USDT",
    network: "TRC20"
  };

  const response = await post(
    "/api/admin/payments/8/reject",
    99,
    { note: "Invalid payment proof" },
    999999
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.payment.status, "rejected");
  assert.equal(data.payment.review_note, "Invalid payment proof");
  assert.equal(adminPaymentStatus, "rejected");
});

test("owner cannot reject a payment that has already been reviewed", async () => {
  adminPayment = {
    id: 9,
    user_id: 1,
    status: "pending",
    txid: "1".repeat(64),
    amount: "20.00",
    currency: "USDT",
    network: "TRC20"
  };
  adminPaymentStatus = "approved";

  const response = await post(
    "/api/admin/payments/9/reject", 99, {}, 999999
  );
  const data = await response.json();

  assert.equal(response.status, 409);
  assert.match(data.error, /already been reviewed/);
  assert.equal(adminPaymentStatus, "approved");
});
