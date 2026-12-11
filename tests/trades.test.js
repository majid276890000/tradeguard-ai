const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { once } = require("node:events");

process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
process.env.SESSION_SECRET ||= "tradeguard-test-secret-only";
process.env.TELEGRAM_BOT_TOKEN ||= "test-token";

const { pool } = require("../db");

let rows = [];
let nextId = 1;

pool.query = async (sql, params = []) => {
  const query = sql.replace(/\s+/g, " ").trim();

  if (query.startsWith("INSERT INTO trades")) {
    const [userId, market, marketType, side, entry, exit, quantity, fees, pnl, date, clientId] = params;

    const duplicate = rows.find(
      row => row.user_id === userId && row.client_trade_id === clientId
    );

    if (duplicate) return { rows: [], rowCount: 0 };

    const row = {
      id: String(nextId++),
      user_id: userId,
      client_trade_id: clientId,
      market,
      market_type: marketType,
      side,
      entry: String(entry),
      exit: String(exit),
      quantity: String(quantity),
      fees: String(fees),
      pnl: String(pnl),
      trade_date: date
    };

    rows.push(row);
    return { rows: [row], rowCount: 1 };
  }

  if (query.includes("WHERE user_id = $1 AND client_trade_id = $2")) {
    const row = rows.find(
      item => item.user_id === params[0] &&
              item.client_trade_id === params[1]
    );
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }

  if (query.startsWith("SELECT id, market_type")) {
    const result = rows
      .filter(row => row.user_id === params[0])
      .sort((a, b) => new Date(b.trade_date) - new Date(a.trade_date));

    return { rows: result, rowCount: result.length };
  }

  if (query.startsWith("DELETE FROM trades")) {
    const index = rows.findIndex(
      row => row.id === String(params[0]) &&
             row.user_id === params[1]
    );

    if (index === -1) return { rows: [], rowCount: 0 };

    const [deleted] = rows.splice(index, 1);
    return { rows: [{ id: deleted.id }], rowCount: 1 };
  }

  throw new Error("Unexpected test SQL: " + query);
};

const { app } = require("../server");

const secret = process.env.SESSION_SECRET;
let server;
let baseUrl;

function token(userId) {
  return jwt.sign(
    { userId: String(userId), telegramId: String(userId + 1000) },
    secret,
    {
      expiresIn: "1h",
      issuer: "tradeguard-ai",
      audience: "tradeguard-ai"
    }
  );
}

function headers(userId) {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${token(userId)}`
  };
}

const sampleTrade = {
  clientTradeId: "test-trade-001",
  market: "Spot",
  side: "Long",
  entry: 100,
  exit: 110,
  qty: 2,
  fees: 1,
  date: "2026-12-10T10:00:00.000Z"
};

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  rows = [];
  nextId = 1;
});

after(async () => {
  if (server) {
    await new Promise(resolve => server.close(resolve));
  }
});

test("rejects requests without authentication", async () => {
  const response = await fetch(`${baseUrl}/api/trades`);
  assert.equal(response.status, 401);
});

test("creates a trade and calculates PnL on the server", async () => {
  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify(sampleTrade)
  });

  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.trade.pnl, 19);
  assert.equal(body.trade.clientTradeId, sampleTrade.clientTradeId);
});

test("accepts an identical duplicate without inserting twice", async () => {
  const send = () => fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify(sampleTrade)
  });

  const first = await send();
  const second = await send();
  const body = await second.json();

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(body.duplicate, true);
  assert.equal(rows.length, 1);
});

test("rejects reuse of a trade ID with different data", async () => {
  await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify(sampleTrade)
  });

  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify({ ...sampleTrade, exit: 120 })
  });

  assert.equal(response.status, 409);
  assert.equal(rows.length, 1);
});

test("rejects invalid trade data", async () => {
  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify({ ...sampleTrade, entry: -5 })
  });

  assert.equal(response.status, 400);
});

test("lists only the authenticated user's trades", async () => {
  for (const userId of [10, 20]) {
    await fetch(`${baseUrl}/api/trades`, {
      method: "POST",
      headers: headers(userId),
      body: JSON.stringify(sampleTrade)
    });
  }

  const response = await fetch(`${baseUrl}/api/trades`, {
    headers: headers(10)
  });

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.trades.length, 1);
  assert.equal(body.trades[0].id, "1");
});

test("prevents one user from deleting another user's trade", async () => {
  await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify(sampleTrade)
  });

  const response = await fetch(`${baseUrl}/api/trades/1`, {
    method: "DELETE",
    headers: headers(20)
  });

  assert.equal(response.status, 404);
  assert.equal(rows.length, 1);
});

test("allows the owner to delete their own trade", async () => {
  await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify(sampleTrade)
  });

  const response = await fetch(`${baseUrl}/api/trades/1`, {
    method: "DELETE",
    headers: headers(10)
  });

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.id, "1");
  assert.equal(rows.length, 0);
});

test("rejects invalid trade IDs", async () => {
  const response = await fetch(`${baseUrl}/api/trades/abc`, {
    method: "DELETE",
    headers: headers(10)
  });

  assert.equal(response.status, 400);
});

test("rejects numeric values outside database limits", async () => {
  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify({ ...sampleTrade, entry: 1e18 })
  });

  assert.equal(response.status, 400);
});

test("rejects calculated PnL outside supported limits", async () => {
  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify({
      ...sampleTrade,
      entry: 1e17,
      exit: 9e17,
      qty: 10
    })
  });

  assert.equal(response.status, 400);
});

test("rejects trade dates more than 24 hours in the future", async () => {
  const futureDate = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();

  const response = await fetch(`${baseUrl}/api/trades`, {
    method: "POST",
    headers: headers(10),
    body: JSON.stringify({ ...sampleTrade, date: futureDate })
  });

  assert.equal(response.status, 400);
});
