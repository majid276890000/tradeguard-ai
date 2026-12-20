require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");
const { TronWeb } = require("tronweb");
const tronWeb = new TronWeb({ fullHost: "https://api.trongrid.io" });
const jwt = require("jsonwebtoken");
const { pool } = require("./db");
const { verifyTelegramInitData, requireAuth } = require("./auth");

function requireOwner(req, res, next) {
  const ownerId = process.env.OWNER_TELEGRAM_ID;

  if (!ownerId || req.telegramId !== ownerId) {
    return res.status(403).json({ error: "Owner access required" });
  }

  next();
}


// Convert a TRON Base58Check address to its 21-byte hexadecimal form.
function tronAddressToHex(address) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

  if (typeof address !== "string" || !address.startsWith("T")) {
    throw new Error("Invalid TRON address");
  }

  let value = 0n;

  for (const char of address) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error("Invalid TRON address");
    value = value * 58n + BigInt(digit);
  }

  let hex = value.toString(16);
  if (hex.length % 2) hex = "0" + hex;

  let bytes = Buffer.from(hex, "hex");
  let leadingZeros = 0;

  while (address[leadingZeros] === "1") leadingZeros++;

  bytes = Buffer.concat([Buffer.alloc(leadingZeros), bytes]);

  if (bytes.length !== 25) {
    throw new Error("Invalid TRON address length");
  }

  const payload = bytes.subarray(0, 21);
  const checksum = bytes.subarray(21);
  const firstHash = crypto.createHash("sha256").update(payload).digest();
  const expected = crypto.createHash("sha256").update(firstHash).digest().subarray(0, 4);

  if (!crypto.timingSafeEqual(checksum, expected) || payload[0] !== 0x41) {
    throw new Error("Invalid TRON address checksum");
  }

  return payload.toString("hex").toLowerCase();
}

// Verify an exact 20 USDT TRC20 payment.
async function verifyUsdtTrc20Payment(txid) {
  const apiKey = process.env.TRONGRID_API_KEY;
  const treasuryAddress = process.env.TRON_WALLET_ADDRESS;

  if (!apiKey || !treasuryAddress) {
    return { status: "unavailable", reason: "TRON configuration is missing" };
  }

  if (typeof txid !== "string" || !/^[a-fA-F0-9]{64}$/.test(txid)) {
    return { status: "invalid", reason: "Invalid transaction ID" };
  }

  const USDT_CONTRACT = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
  const TRANSFER_TOPIC =
    "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const REQUIRED_AMOUNT = 20000000n;

  let recipientHex;

  try {
    recipientHex = tronAddressToHex(treasuryAddress).slice(2);
  } catch {
    return { status: "unavailable", reason: "Configured TRON wallet address is invalid" };
  }

  async function tronPost(endpoint) {
    const response = await fetch(
      "https://api.trongrid.io/walletsolidity/" + endpoint,
      {
        method: "POST",
        headers: {
          "TRON-PRO-API-KEY": apiKey,
          "Accept": "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ value: txid }),
        signal: AbortSignal.timeout(12000)
      }
    );

    if (!response.ok) {
      throw new Error("TronGrid HTTP " + response.status);
    }

    const data = await response.json();

    if (data.Error || data.error) {
      throw new Error("TronGrid returned an API error");
    }

    return data;
  }

  try {
    const transaction = await tronPost("gettransactionbyid");

    if (!transaction || !Array.isArray(transaction.raw_data?.contract)) {
      return { status: "pending", reason: "Transaction is not solidified yet" };
    }

    if (
      typeof transaction.txID !== "string" ||
      transaction.txID.toLowerCase() !== txid.toLowerCase()
    ) {
      return { status: "invalid", reason: "Transaction ID does not match" };
    }

    const contractResult = transaction.ret?.[0]?.contractRet;

    if (contractResult && contractResult !== "SUCCESS") {
      return { status: "invalid", reason: "Transaction execution was not successful" };
    }

    if (transaction.raw_data.contract.length !== 1) {
      return { status: "invalid", reason: "Multiple contract operations are not accepted" };
    }

    const trigger = transaction.raw_data.contract[0];
    const triggerValue = trigger?.parameter?.value;
    const callData = triggerValue?.data;

    if (
      trigger.type !== "TriggerSmartContract" ||
      typeof triggerValue?.contract_address !== "string" ||
      triggerValue.contract_address.toLowerCase() !== "41" + USDT_CONTRACT ||
      typeof triggerValue.owner_address !== "string" ||
      !/^41[a-f0-9]{40}$/i.test(triggerValue.owner_address) ||
      typeof callData !== "string" ||
      !/^a9059cbb[a-f0-9]{128}$/i.test(callData)
    ) {
      return {
        status: "invalid",
        reason: "Transaction is not a valid standard USDT transfer"
      };
    }

    const recipientWord = callData.slice(8, 72).toLowerCase();
    if (!/^0{24}[a-f0-9]{40}$/.test(recipientWord)) {
      return { status: "invalid", reason: "Invalid ABI recipient address encoding" };
    }

    const callRecipientHex = recipientWord.slice(24);
    const callAmountHex = callData.slice(72, 136).toLowerCase();
    const callSenderAddress = TronWeb.address.fromHex(
      triggerValue.owner_address
    );

    if (
      !TronWeb.isAddress(callSenderAddress) ||
      callRecipientHex !== recipientHex.toLowerCase() ||
      BigInt("0x" + callAmountHex) !== REQUIRED_AMOUNT
    ) {
      return {
        status: "invalid",
        reason: "Contract call recipient or amount does not match"
      };
    }

    const receipt = await tronPost("gettransactioninfobyid");

    if (!receipt || receipt.id?.toLowerCase() !== txid.toLowerCase()) {
      return {
        status: "pending",
        reason: "Solidified transaction receipt is not available yet"
      };
    }

    if (receipt.result === "FAILED" || receipt.receipt?.result !== "SUCCESS") {
      return { status: "invalid", reason: "Transaction execution was not successful" };
    }

    if (!Array.isArray(receipt.log)) {
      return { status: "invalid", reason: "Transaction logs are missing" };
    }

    const matchingTransfers = receipt.log.filter(log => {
      if (
        !log ||
        typeof log.address !== "string" ||
        !Array.isArray(log.topics) ||
        typeof log.data !== "string"
      ) {
        return false;
      }

      const topics = log.topics.map(topic =>
        typeof topic === "string"
          ? topic.replace(/^0x/i, "").toLowerCase()
          : ""
      );

      const contractAddress = log.address
        .replace(/^0x/i, "")
        .replace(/^41/i, "")
        .toLowerCase();

      return (
        contractAddress === USDT_CONTRACT &&
        topics.length === 3 &&
        topics[0] === TRANSFER_TOPIC &&
        /^[a-f0-9]{64}$/.test(topics[1]) &&
        !/^0{64}$/.test(topics[1]) &&
        topics[2] === recipientHex.padStart(64, "0")
      );
    });

    if (matchingTransfers.length !== 1) {
      return {
        status: "invalid",
        reason: "Expected exactly one USDT transfer to the configured wallet"
      };
    }

    const transfer = matchingTransfers[0];
    const topics = transfer.topics.map(topic =>
      String(topic).replace(/^0x/i, "").toLowerCase()
    );
    const amountHex = String(transfer.data || "").replace(/^0x/i, "");

    if (!/^[a-f0-9]{64}$/.test(amountHex)) {
      return { status: "invalid", reason: "Invalid USDT transfer amount" };
    }

    if (BigInt("0x" + amountHex) !== REQUIRED_AMOUNT) {
      return {
        status: "invalid",
        reason: "USDT transfer amount is not exactly 20 USDT"
      };
    }

    if (!/^0{24}[a-f0-9]{40}$/.test(topics[1])) {
      return { status: "invalid", reason: "Invalid sender address encoding" };
    }

    const senderHex = topics[1].slice(24);
    const senderAddress = TronWeb.address.fromHex("41" + senderHex);

    if (!TronWeb.isAddress(senderAddress)) {
      return { status: "invalid", reason: "Invalid sender wallet address" };
    }

    if (senderAddress !== callSenderAddress) {
      return {
        status: "invalid",
        reason: "Transfer log sender does not match the contract call sender"
      };
    }

    return {
      status: "valid",
      senderAddress
    };
  } catch (error) {
    console.error("TRON payment verification failed:", error.message);
    return {
      status: "unavailable",
      reason: "Could not verify payment with TronGrid"
    };
  }
}


const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET || !process.env.TELEGRAM_BOT_TOKEN) {
  throw new Error("Required authentication environment variables are missing");
}

// Use Cloudflare client IP only when it is a valid IP address.
function rateLimitKeyGenerator(req) {
  return ipKeyGenerator(req.ip);
}

app.use(helmet({ contentSecurityPolicy: false }));

const apiLimiter = rateLimit({
  keyGenerator: rateLimitKeyGenerator,
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." }
});

const authLimiter = rateLimit({
  keyGenerator: rateLimitKeyGenerator,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again later." }
});

const walletLimiter = rateLimit({
  keyGenerator: rateLimitKeyGenerator,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many wallet verification attempts. Please try again later." }
});

const walletCallbackLimiter = rateLimit({
  keyGenerator: rateLimitKeyGenerator,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many wallet callback attempts. Please try again later." }
});

const paymentLimiter = rateLimit({
  keyGenerator: rateLimitKeyGenerator,
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many payment submissions. Please try again later." }
});

app.use(express.json({ limit: "100kb" }));
app.use("/api", apiLimiter);

app.get("/api/health", (req, res) => {
  res.json({
    project: "TradeGuard AI",
    status: "Backend is running"
  });
});

app.post("/api/auth/telegram", authLimiter, async (req, res) => {
  try {
    const { initData } = req.body || {};
    const { telegramId, campaignId } = verifyTelegramInitData(initData);

    const result = await pool.query(
      `INSERT INTO users (telegram_id)
       VALUES ($1)
       ON CONFLICT (telegram_id) DO NOTHING
       RETURNING id, telegram_id`,
      [telegramId]
    );

    const isNewUser = result.rowCount === 1;
    let user = result.rows[0];

    if (!user) {
      const existing = await pool.query(
        "SELECT id, telegram_id FROM users WHERE telegram_id = $1",
        [telegramId]
      );

      if (!existing.rowCount) {
        throw new Error("User record could not be loaded");
      }

      user = existing.rows[0];
    }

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

    if (
      isNewUser &&
      campaignId &&
      process.env.ADPILOT_CONVERSION_URL &&
      process.env.CONVERSION_SECRET
    ) {
      const eventId = crypto.randomUUID();

      fetch(process.env.ADPILOT_CONVERSION_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-conversion-secret": process.env.CONVERSION_SECRET
        },
        body: JSON.stringify({ campaignId, eventId }),
        signal: AbortSignal.timeout(5000)
      }).catch(error => {
        console.error("Signup conversion delivery failed:", error.message);
      });
    }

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
  try {
    const walletResult = await pool.query(
      "SELECT wallet_address, verified_at FROM user_wallets WHERE user_id = $1",
      [req.userId]
    );

    const wallet = walletResult.rows[0];

    return res.json({
      authenticated: true,
      userId: req.userId,
      telegramId: req.telegramId,
      isOwner: Boolean(process.env.OWNER_TELEGRAM_ID) &&
        req.telegramId === process.env.OWNER_TELEGRAM_ID,
      wallet: wallet
        ? {
            connected: true,
            address: wallet.wallet_address,
            verifiedAt: wallet.verified_at
          }
        : {
            connected: false,
            address: null,
            verifiedAt: null
          }
    });
  } catch (error) {
    console.error("Account status failed:", error.message);
    return res.status(500).json({ error: "Could not load account status" });
  }
});


app.get("/api/subscription/status", requireAuth, async (req, res) => {
  const isOwner = Boolean(process.env.OWNER_TELEGRAM_ID) &&
    req.telegramId === process.env.OWNER_TELEGRAM_ID;

  if (isOwner) {
    return res.json({
      active: true,
      permanent: true,
      plan: "lifetime"
    });
  }

  try {
    const result = await pool.query(
      `SELECT starts_at, expires_at
       FROM subscriptions
       WHERE user_id = $1
         AND starts_at <= NOW()
         AND expires_at > NOW()
       ORDER BY expires_at DESC
       LIMIT 1`,
      [req.userId]
    );

    const subscription = result.rows[0];

    res.json({
      active: Boolean(subscription),
      permanent: false,
      plan: subscription ? "pro" : "free",
      expiresAt: subscription ? subscription.expires_at : null
    });
  } catch (error) {
    console.error("Subscription status failed:", error.message);
    res.status(500).json({ error: "Could not load subscription status" });
  }
});


// Create a short-lived, single-use TRON wallet ownership challenge.
app.post("/api/wallet/challenge", requireAuth, walletLimiter, async (req, res) => {
  const address = typeof req.body?.address === "string"
    ? req.body.address.trim()
    : "";

  if (!TronWeb.isAddress(address)) {
    return res.status(400).json({ error: "Invalid TRON wallet address" });
  }

  try {
    const challengeId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const message = [
      "TradeGuard AI wallet ownership verification",
      "Account: " + req.telegramId,
      "Wallet: " + address,
      "Challenge: " + challengeId,
      "Expires: " + expiresAt.toISOString(),
      "This message is for one-time wallet verification only."
    ].join("\n");

    await pool.query(
      `INSERT INTO wallet_challenges
         (id, user_id, wallet_address, message, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [challengeId, req.userId, address, message, expiresAt]
    );

    return res.status(201).json({
      challengeId,
      message,
      expiresAt: expiresAt.toISOString()
    });
  } catch (error) {
    console.error("Wallet challenge creation failed:", error.message);
    return res.status(500).json({ error: "Could not create wallet challenge" });
  }
});


// Receive the signed ownership challenge from TronLink DeepLink.
app.post("/api/wallet/tronlink-callback", walletCallbackLimiter, async (req, res) => {
  console.log("TronLink callback received:", {
    bodyType: typeof req.body,
    fields: req.body && typeof req.body === "object" ? Object.keys(req.body) : []
  });
  res.on("finish", () => {
    console.log("TronLink callback response:", {
      status: res.statusCode
    });
  });
  const actionId = typeof req.body?.actionId === "string"
    ? req.body.actionId.trim()
    : "";
  const code = req.body?.code;
  const callbackId = req.body?.id;
  const callbackMessage = typeof req.body?.message === "string"
    ? req.body.message.trim()
    : "";
  const signature = typeof req.body?.signedData === "string"
    ? req.body.signedData.trim()
    : "";

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actionId)) {
    return res.status(400).json({ error: "Invalid action ID" });
  }

  if (!Number.isSafeInteger(callbackId) || !callbackMessage) {
    return res.status(400).json({ error: "Invalid TronLink callback fields" });
  }

  if (code !== 0) {
    return res.status(400).json({ error: "TronLink signing was not completed" });
  }

  if (!/^(0x)?[a-fA-F0-9]{130}$/.test(signature)) {
    return res.status(400).json({ error: "Invalid signature format" });
  }

  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT id, user_id, wallet_address, message, expires_at, consumed_at " +
      "FROM wallet_challenges WHERE id = $1 FOR UPDATE",
      [actionId]
    );
    const challenge = result.rows[0];

    if (!challenge) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Challenge not found" });
    }

    if (challenge.consumed_at) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Challenge has already been used" });
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return res.status(410).json({ error: "Challenge has expired" });
    }

    let signatureMatches = false;
    try {
      const messageHex = Buffer.from(challenge.message, "utf8").toString("hex");
      signatureMatches = await tronWeb.trx.verifyMessage(
        messageHex,
        signature,
        challenge.wallet_address,
        true
      );
    } catch (error) {
      console.error("TronLink V1 signature verification failed:", error.message);
      await client.query("ROLLBACK");
      return res.status(403).json({
        error: "Signature does not match the requested wallet"
      });
    }

    if (signatureMatches !== true) {
      await client.query("ROLLBACK");
      return res.status(403).json({
        error: "Signature does not match the requested wallet"
      });
    }

    const existing = await client.query(
      "SELECT wallet_address FROM user_wallets WHERE user_id = $1 FOR UPDATE",
      [challenge.user_id]
    );

    if (
      existing.rows[0] &&
      existing.rows[0].wallet_address !== challenge.wallet_address
    ) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "A different wallet is already linked to this account"
      });
    }

    if (existing.rows[0]) {
      await client.query(
        "UPDATE user_wallets SET verified_at = NOW() WHERE user_id = $1",
        [challenge.user_id]
      );
    } else {
      await client.query(
        "INSERT INTO user_wallets (user_id, wallet_address) VALUES ($1, $2)",
        [challenge.user_id, challenge.wallet_address]
      );
    }

    const consumed = await client.query(
      "UPDATE wallet_challenges SET consumed_at = NOW() " +
      "WHERE id = $1 AND consumed_at IS NULL",
      [actionId]
    );

    if (consumed.rowCount !== 1) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Challenge could not be consumed" });
    }

    await client.query("COMMIT");
    return res.json({
      success: true,
      verified: true,
      walletAddress: challenge.wallet_address
    });
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch {}
    }

    if (error.code === "23505") {
      return res.status(409).json({
        error: "This wallet is already linked to another account"
      });
    }

    console.error("TronLink callback verification failed:", error.message);
    return res.status(500).json({ error: "Could not verify TronLink callback" });
  } finally {
    if (client) client.release();
  }
});

// Verify wallet ownership with a single-use signed challenge.
app.post("/api/wallet/verify", requireAuth, walletLimiter, async (req, res) => {
  const challengeId = typeof req.body?.challengeId === "string"
    ? req.body.challengeId.trim()
    : "";
  const signature = typeof req.body?.signature === "string"
    ? req.body.signature.trim()
    : "";

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(challengeId)) {
    return res.status(400).json({ error: "Invalid challenge ID" });
  }

  if (!/^(0x)?[a-fA-F0-9]{130}$/.test(signature)) {
    return res.status(400).json({ error: "Invalid signature format" });
  }

  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT id, user_id, wallet_address, message, expires_at, consumed_at " +
      "FROM wallet_challenges WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [challengeId, req.userId]
    );

    const challenge = result.rows[0];

    if (!challenge) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Challenge not found" });
    }

    if (challenge.consumed_at) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Challenge has already been used" });
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return res.status(410).json({ error: "Challenge has expired" });
    }

    let recoveredAddress;

    try {
      recoveredAddress = await tronWeb.trx.verifyMessageV2(
        challenge.message,
        signature
      );
    } catch {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Wallet signature verification failed" });
    }

    if (
      typeof recoveredAddress !== "string" ||
      recoveredAddress !== challenge.wallet_address
    ) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Signature does not match the requested wallet" });
    }

    const existing = await client.query(
      "SELECT wallet_address FROM user_wallets WHERE user_id = $1 FOR UPDATE",
      [req.userId]
    );

    if (
      existing.rows[0] &&
      existing.rows[0].wallet_address !== challenge.wallet_address
    ) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "A different wallet is already linked to this account"
      });
    }

    if (existing.rows[0]) {
      await client.query(
        "UPDATE user_wallets SET verified_at = NOW() WHERE user_id = $1",
        [req.userId]
      );
    } else {
      await client.query(
        "INSERT INTO user_wallets (user_id, wallet_address) VALUES ($1, $2)",
        [req.userId, challenge.wallet_address]
      );
    }

    const consumed = await client.query(
      "UPDATE wallet_challenges SET consumed_at = NOW() " +
      "WHERE id = $1 AND user_id = $2 AND consumed_at IS NULL",
      [challengeId, req.userId]
    );

    if (consumed.rowCount !== 1) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "Challenge could not be consumed"
      });
    }

    await client.query("COMMIT");

    return res.json({
      success: true,
      walletAddress: challenge.wallet_address,
      verified: true
    });
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch {}
    }

    if (error.code === "23505") {
      return res.status(409).json({
        error: "This wallet is already linked to another account"
      });
    }

    console.error("Wallet verification failed:", error.message);
    return res.status(500).json({ error: "Could not verify wallet ownership" });
  } finally {
    if (client) client.release();
  }
});

// Submit a TRC20 payment TXID for manual admin review.
app.post("/api/payments", requireAuth, paymentLimiter, async (req, res) => {
  const isOwner = Boolean(process.env.OWNER_TELEGRAM_ID) &&
    req.telegramId === process.env.OWNER_TELEGRAM_ID;

  if (isOwner) {
    return res.status(403).json({ error: "Owner has lifetime access" });
  }

  const txid = typeof req.body?.txid === "string"
    ? req.body.txid.trim().toLowerCase()
    : "";

  if (!/^[a-f0-9]{64}$/.test(txid)) {
    return res.status(400).json({ error: "Invalid transaction ID" });
  }

  try {
    const walletResult = await pool.query(
      "SELECT wallet_address FROM user_wallets WHERE user_id = $1",
      [req.userId]
    );

    if (!walletResult.rows[0]) {
      return res.status(403).json({
        error: "Verify and link your TRON wallet before submitting payment"
      });
    }

    const linkedWallet = walletResult.rows[0].wallet_address;
    const verification = await verifyUsdtTrc20Payment(txid);

    if (verification.status === "pending") {
      return res.status(409).json({
        error: "Transaction is not confirmed yet. Please try again later."
      });
    }

    if (verification.status === "invalid") {
      return res.status(422).json({
        error: "On-chain payment verification failed",
        reason: verification.reason
      });
    }

    if (verification.status !== "valid") {
      return res.status(502).json({
        error: "Payment verification is temporarily unavailable"
      });
    }

    if (
      typeof verification.senderAddress !== "string" ||
      verification.senderAddress !== linkedWallet
    ) {
      return res.status(403).json({
        error: "The transaction sender does not match your verified wallet"
      });
    }

    const result = await pool.query(
      "INSERT INTO payments (user_id, txid) " +
      "VALUES ($1, $2) " +
      "RETURNING id, amount, currency, network, txid, status, created_at",
      [req.userId, txid]
    );

    return res.status(201).json({
      success: true,
      payment: result.rows[0],
      message: "Payment verified and submitted for admin review"
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        error: "This transaction ID has already been submitted"
      });
    }

    console.error("Payment submission failed:", error.message);
    return res.status(500).json({ error: "Could not submit payment" });
  }
});


// Return only the authenticated user's payment history.
app.get("/api/payments/mine", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, amount, currency, network, txid, status,
              created_at, reviewed_at
       FROM payments
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.userId]
    );

    res.json({ payments: result.rows });
  } catch (error) {
    console.error("Payment history failed:", error.message);
    res.status(500).json({ error: "Could not load payment history" });
  }
});


// Public payment instructions for authenticated users.
app.get("/api/payments/config", requireAuth, (req, res) => {
  const walletAddress = process.env.TRON_WALLET_ADDRESS;

  if (!walletAddress) {
    return res.status(503).json({
      error: "Payment configuration is unavailable"
    });
  }

  res.json({
    amount: 20,
    currency: "USDT",
    network: "TRC20",
    walletAddress,
    activation: "Manual review required"
  });
});


// Owner-only TronGrid connectivity check.
app.get("/api/admin/trongrid-status", requireAuth, requireOwner, async (req, res) => {
  const apiKey = process.env.TRONGRID_API_KEY;

  if (!apiKey) {
    return res.status(503).json({
      connected: false,
      message: "TronGrid API key is missing"
    });
  }

  try {
    const response = await fetch(
      "https://api.trongrid.io/wallet/getnowblock",
      {
        method: "POST",
        headers: {
          "TRON-PRO-API-KEY": apiKey,
          "Accept": "application/json",
          "Content-Type": "application/json"
        },
        body: "{}",
        signal: AbortSignal.timeout(10000)
      }
    );

    const data = await response.json();

    if (!response.ok || !data.blockID) {
      return res.status(502).json({
        connected: false,
        message: "TronGrid request failed",
        upstreamStatus: response.status
      });
    }

    return res.json({
      connected: true,
      network: "TRON Mainnet",
      blockAvailable: true
    });
  } catch (error) {
    console.error("TronGrid connectivity check failed:", error.name);

    return res.status(502).json({
      connected: false,
      message: "Could not connect to TronGrid"
    });
  }
});

// Owner-only list of payments awaiting review.
app.get("/api/admin/payments/pending", requireAuth, requireOwner, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.user_id, u.telegram_id, p.amount,
              p.currency, p.network, p.txid, p.status, p.created_at
       FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE p.status = 'pending'
       ORDER BY p.created_at ASC
       LIMIT 100`
    );

    res.json({ payments: result.rows });
  } catch (error) {
    console.error("Admin pending payments failed:", error.message);
    res.status(500).json({ error: "Could not load pending payments" });
  }
});


// Owner-only payment approval and 90-day subscription activation.
app.post("/api/admin/payments/:id/approve", requireAuth, requireOwner, async (req, res) => {
  const paymentId = req.params.id;

  if (!/^[1-9][0-9]*$/.test(paymentId)) {
    return res.status(400).json({ error: "Invalid payment ID" });
  }

  let client;
  let transactionStarted = false;

  try {
    // Read and verify the payment before opening a database transaction.
    const initialResult = await pool.query(
      `SELECT id, user_id, status, txid, amount, currency, network
       FROM payments WHERE id = $1`,
      [paymentId]
    );

    const initialPayment = initialResult.rows[0];

    if (!initialPayment) {
      return res.status(404).json({ error: "Payment not found" });
    }

    if (initialPayment.status !== "pending") {
      return res.status(409).json({
        error: "Payment has already been reviewed"
      });
    }

    if (
      Number(initialPayment.amount) !== 20 ||
      initialPayment.currency !== "USDT" ||
      initialPayment.network !== "TRC20"
    ) {
      return res.status(422).json({
        error: "Payment record does not match the required plan"
      });
    }

    const verification = await verifyUsdtTrc20Payment(initialPayment.txid);

    if (verification.status !== "valid") {
      if (verification.status === "pending") {
        return res.status(409).json({
          error: "Transaction is not confirmed yet. Payment remains pending."
        });
      }

      if (verification.status === "invalid") {
        return res.status(422).json({
          error: "On-chain payment verification failed",
          reason: verification.reason
        });
      }

      return res.status(502).json({
        error: "Payment verification is temporarily unavailable"
      });
    }

    // Re-check and lock the payment after external verification.
    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;

    const lockedResult = await client.query(
      `SELECT id, user_id, status, txid, amount, currency, network
       FROM payments WHERE id = $1 FOR UPDATE`,
      [paymentId]
    );

    const payment = lockedResult.rows[0];

    if (!payment) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(404).json({ error: "Payment not found" });
    }

    if (payment.status !== "pending") {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(409).json({
        error: "Payment has already been reviewed"
      });
    }

    if (
      payment.txid !== initialPayment.txid ||
      Number(payment.amount) !== 20 ||
      payment.currency !== "USDT" ||
      payment.network !== "TRC20"
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(422).json({
        error: "Payment record changed or does not match the required plan"
      });
    }

    // Require the on-chain sender to match this user's verified wallet.
    const walletResult = await client.query(
      "SELECT wallet_address FROM user_wallets WHERE user_id = $1 FOR UPDATE",
      [payment.user_id]
    );

    const linkedWallet = walletResult.rows[0]?.wallet_address;

    if (
      !linkedWallet ||
      typeof verification.senderAddress !== "string" ||
      verification.senderAddress !== linkedWallet
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(422).json({
        error: "Verified wallet does not match the transaction sender"
      });
    }

    // Serialize subscription renewals for this user.
    await client.query(
      "SELECT id FROM users WHERE id = $1 FOR UPDATE",
      [payment.user_id]
    );

    const subscriptionResult = await client.query(
      `SELECT GREATEST(
         NOW(),
         COALESCE(MAX(expires_at), NOW())
       ) AS starts_at
       FROM subscriptions
       WHERE user_id = $1 AND expires_at > NOW()`,
      [payment.user_id]
    );

    const startsAt = subscriptionResult.rows[0].starts_at;

    const insertedSubscription = await client.query(
      `INSERT INTO subscriptions
         (user_id, payment_id, plan, starts_at, expires_at)
       VALUES
         ($1, $2, 'pro', $3, $3::timestamptz + INTERVAL '90 days')
       RETURNING id, starts_at, expires_at`,
      [payment.user_id, payment.id, startsAt]
    );

    const paymentUpdate = await client.query(
      `UPDATE payments
       SET status = 'approved',
           reviewed_at = NOW(),
           reviewed_by = $2
       WHERE id = $1 AND status = 'pending'`,
      [payment.id, req.userId]
    );

    if (paymentUpdate.rowCount !== 1) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(409).json({
        error: "Payment status changed; approval was cancelled"
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;

    return res.json({
      success: true,
      message: "Payment verified and Pro subscription activated",
      subscription: insertedSubscription.rows[0]
    });
  } catch (error) {
    if (client && transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Payment rollback failed:", rollbackError.message);
      }
    }

    console.error("Payment approval failed:", error.message);
    return res.status(500).json({ error: "Could not approve payment" });
  } finally {
    if (client) client.release();
  }
});


// Owner-only rejection of pending payments.
app.post("/api/admin/payments/:id/reject", requireAuth, requireOwner, async (req, res) => {
  const paymentId = req.params.id;
  const note = typeof req.body?.note === "string"
    ? req.body.note.trim().slice(0, 500)
    : "";

  if (!/^[1-9][0-9]*$/.test(paymentId)) {
    return res.status(400).json({ error: "Invalid payment ID" });
  }

  try {
    const result = await pool.query(
      `UPDATE payments
       SET status = 'rejected',
           reviewed_at = NOW(),
           reviewed_by = $2,
           review_note = $3
       WHERE id = $1
         AND status = 'pending'
       RETURNING id, status, reviewed_at, review_note`,
      [paymentId, req.userId, note || null]
    );

    if (!result.rows.length) {
      const existing = await pool.query(
        "SELECT id FROM payments WHERE id = $1",
        [paymentId]
      );

      if (!existing.rows.length) {
        return res.status(404).json({ error: "Payment not found" });
      }

      return res.status(409).json({
        error: "Payment has already been reviewed"
      });
    }

    res.json({
      success: true,
      message: "Payment rejected",
      payment: result.rows[0]
    });
  } catch (error) {
    console.error("Payment rejection failed:", error.message);
    res.status(500).json({ error: "Could not reject payment" });
  }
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
      ![entry, exit, qty, fees].every(value => Math.abs(value) < 1e18) ||
      entry <= 0 || exit <= 0 || qty <= 0 || fees < 0
    ) {
      return res.status(400).json({ error: "Invalid trade data" });
    }

    const tradeDate = date === undefined ? new Date() : new Date(date);

    if (
      !Number.isFinite(tradeDate.getTime()) ||
      tradeDate.getTime() > Date.now() + 24 * 60 * 60 * 1000
    ) {
      return res.status(400).json({ error: "Invalid trade date" });
    }

    const marketType = market.toUpperCase();
    const tradeSide = side.toUpperCase();
    const gross = (exit - entry) * qty * (side === "Long" ? 1 : -1);
    const pnl = gross - fees;

    if (!Number.isFinite(pnl) || Math.abs(pnl) >= 1e18) {
      return res.status(400).json({ error: "Trade values exceed supported limits" });
    }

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

if (require.main === module) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`TradeGuard AI running on port ${PORT}`);
  });
}

module.exports = { app, verifyUsdtTrc20Payment, tronAddressToHex, tronWeb };
