const crypto = require("crypto");
const jwt = require("jsonwebtoken");

function verifyTelegramInitData(initData) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken || !process.env.SESSION_SECRET) {
    throw new Error("Authentication environment is not configured");
  }

  if (typeof initData !== "string" || !initData) {
    throw new Error("Telegram authentication data is missing");
  }

  const params = new URLSearchParams(initData);
  const entries = [...params.entries()];

  if (entries.length !== new Set(entries.map(([key]) => key)).size) {
    throw new Error("Duplicate authentication fields");
  }

  const hash = params.get("hash");

  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    throw new Error("Invalid Telegram signature");
  }

  const dataCheckString = entries
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const received = Buffer.from(hash, "hex");
  const calculated = Buffer.from(calculatedHash, "hex");

  if (
    received.length !== calculated.length ||
    !crypto.timingSafeEqual(received, calculated)
  ) {
    throw new Error("Telegram signature verification failed");
  }

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(authDate) ||
    authDate > now + 60 ||
    now - authDate > 86400
  ) {
    throw new Error("Telegram authentication data has expired");
  }

  let user;

  try {
    user = JSON.parse(params.get("user") || "null");
  } catch {
    throw new Error("Invalid Telegram user data");
  }

  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new Error("Invalid Telegram user");
  }

  const startParam = params.get("start_param") || "";
  const campaignMatch = /^campaign_([1-9][0-9]*)$/.exec(startParam);

  return {
    telegramId: String(user.id),
    campaignId: campaignMatch ? campaignMatch[1] : null
  };
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : "";

  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }

  try {
    const payload = jwt.verify(token, process.env.SESSION_SECRET, {
      issuer: "tradeguard-ai",
      audience: "tradeguard-ai"
    });

    if (
      !payload ||
      typeof payload !== "object" ||
      typeof payload.userId !== "string" ||
      !/^[1-9]\d*$/.test(payload.userId) ||
      typeof payload.telegramId !== "string" ||
      !/^[1-9]\d*$/.test(payload.telegramId)
    ) {
      throw new Error("Invalid session identity");
    }

    req.userId = payload.userId;
    req.telegramId = payload.telegramId;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired session" });
  }
}

module.exports = { verifyTelegramInitData, requireAuth };
