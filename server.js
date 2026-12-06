require("dotenv").config();

const express = require("express");
const path = require("path");
const jwt = require("jsonwebtoken");
const { pool } = require("./db");
const { verifyTelegramInitData, requireAuth } = require("./auth");

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET || !process.env.TELEGRAM_BOT_TOKEN) {
  throw new Error("Required authentication environment variables are missing");
}

app.use(express.json({ limit: "100kb" }));

app.get("/api/health", (req, res) => {
  res.json({
    project: "TradeGuard AI",
    status: "Backend is running"
  });
});

app.post("/api/auth/telegram", async (req, res) => {
  try {
    const { initData } = req.body || {};
    const { telegramId } = verifyTelegramInitData(initData);

    const result = await pool.query(
      `INSERT INTO users (telegram_id)
       VALUES ($1)
       ON CONFLICT (telegram_id)
       DO UPDATE SET telegram_id = EXCLUDED.telegram_id
       RETURNING id, telegram_id`,
      [telegramId]
    );

    const user = result.rows[0];

    const token = jwt.sign(
      {
        userId: String(user.id),
        telegramId: String(user.telegram_id)
      },
      process.env.SESSION_SECRET,
      {
        expiresIn: "7d",
        issuer: "tradeguard-ai",
        audience: "tradeguard-ai"
      }
    );

    res.json({
      success: true,
      token,
      user: {
        id: String(user.id),
        telegramId: String(user.telegram_id)
      }
    });
  } catch (error) {
    console.error("Telegram login failed:", error.message);
    res.status(401).json({ error: "Telegram login failed" });
  }
});

app.get("/api/me", requireAuth, async (req, res) => {
  res.json({
    authenticated: true,
    userId: req.userId,
    telegramId: req.telegramId
  });
});


app.get("/api/subscription/status", requireAuth, (req, res) => {
  const isOwner = Boolean(process.env.OWNER_TELEGRAM_ID) &&
    req.telegramId === process.env.OWNER_TELEGRAM_ID;

  res.json({
    active: isOwner,
    permanent: isOwner,
    plan: isOwner ? "lifetime" : "free"
  });
});

// All trade records are scoped to the authenticated user.
app.get("/api/trades", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, market_type, side, entry, exit, quantity, fees, pnl, trade_date
       FROM trades
       WHERE user_id = $1
       ORDER BY trade_date DESC`,
      [req.userId]
    );

    res.json({
      trades: result.rows.map(row => ({
        id: String(row.id),
        market: row.market_type === "SPOT" ? "Spot" : "Futures",
        side: row.side === "LONG" ? "Long" : "Short",
        entry: Number(row.entry),
        exit: Number(row.exit),
        qty: Number(row.quantity),
        fees: Number(row.fees),
        pnl: Number(row.pnl),
        date: row.trade_date
      }))
    });
  } catch (error) {
    console.error("Trade list failed:", error.message);
    res.status(500).json({ error: "Could not load trades" });
  }
});

app.post("/api/trades", requireAuth, async (req, res) => {
  try {
    const {
      id,
      clientTradeId,
      market,
      side,
      entry,
      exit,
      qty,
      fees = 0,
      date
    } = req.body || {};

    const clientId = clientTradeId || id;

    if (
      typeof clientId !== "string" ||
      !clientId.trim() ||
      clientId.length > 100 ||
      !["Spot", "Futures"].includes(market) ||
      !["Long", "Short"].includes(side) ||
      ![entry, exit, qty, fees].every(value =>
        typeof value === "number" && Number.isFinite(value)
      ) ||
      entry <= 0 || exit <= 0 || qty <= 0 || fees < 0
    ) {
      return res.status(400).json({ error: "Invalid trade data" });
    }

    const tradeDate = date === undefined ? new Date() : new Date(date);

    if (!Number.isFinite(tradeDate.getTime())) {
      return res.status(400).json({ error: "Invalid trade date" });
    }

    const marketType = market.toUpperCase();
    const tradeSide = side.toUpperCase();
    const gross = (exit - entry) * qty * (side === "Long" ? 1 : -1);
    const pnl = gross - fees;

    const result = await pool.query(
      `INSERT INTO trades
       (user_id, market, market_type, side, entry, exit,
        quantity, fees, pnl, trade_date, client_trade_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (user_id, client_trade_id)
       WHERE client_trade_id IS NOT NULL
       DO NOTHING
       RETURNING id, market_type, side, entry, exit,
                 quantity, fees, pnl, trade_date`,
      [
        req.userId, marketType, marketType, tradeSide,
        entry, exit, qty, fees, pnl, tradeDate, clientId
      ]
    );

    let row = result.rows[0];
    const inserted = Boolean(row);

    if (!row) {
      const existing = await pool.query(
        `SELECT id, market_type, side, entry, exit,
                quantity, fees, pnl, trade_date
         FROM trades
         WHERE user_id = $1 AND client_trade_id = $2`,
        [req.userId, clientId]
      );

      if (!existing.rows.length) {
        return res.status(409).json({
          error: "Trade conflict; retry request"
        });
      }

      row = existing.rows[0];

      const sameTrade =
        row.market_type === marketType &&
        row.side === tradeSide &&
        Number(row.entry) === Number(entry.toFixed(12)) &&
        Number(row.exit) === Number(exit.toFixed(12)) &&
        Number(row.quantity) === Number(qty.toFixed(12)) &&
        Number(row.fees) === Number(fees.toFixed(12)) &&
        Number(row.pnl) === Number(pnl.toFixed(12)) &&
        new Date(row.trade_date).getTime() === tradeDate.getTime();

      if (!sameTrade) {
        return res.status(409).json({
          error: "Trade ID already exists with different data"
        });
      }
    }

    res.status(inserted ? 201 : 200).json({
      success: true,
      duplicate: !inserted,
      trade: {
        id: String(row.id),
        clientTradeId: clientId,
        market: row.market_type === "SPOT" ? "Spot" : "Futures",
        side: row.side === "LONG" ? "Long" : "Short",
        entry: Number(row.entry),
        exit: Number(row.exit),
        qty: Number(row.quantity),
        fees: Number(row.fees),
        pnl: Number(row.pnl),
        date: row.trade_date
      }
    });
  } catch (error) {
    console.error("Trade save failed:", error.message);
    res.status(500).json({ error: "Could not save trade" });
  }
});

app.delete("/api/trades/:id", requireAuth, async (req, res) => {
  try {
    if (!/^[1-9]\d*$/.test(req.params.id)) {
      return res.status(400).json({ error: "Invalid trade ID" });
    }

    const result = await pool.query(
      `DELETE FROM trades
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [req.params.id, req.userId]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: "Trade not found" });
    }

    res.json({ success: true, id: String(result.rows[0].id) });
  } catch (error) {
    console.error("Trade delete failed:", error.message);
    res.status(500).json({ error: "Could not delete trade" });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`TradeGuard AI running on port ${PORT}`);
});
