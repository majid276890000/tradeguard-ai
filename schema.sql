CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  telegram_id BIGINT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trades (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market VARCHAR(30) NOT NULL,
  market_type VARCHAR(10) NOT NULL
    CHECK (market_type IN ('SPOT', 'FUTURES')),
  side VARCHAR(10) NOT NULL
    CHECK (side IN ('LONG', 'SHORT')),
  entry NUMERIC(30,12) NOT NULL CHECK (entry > 0),
  exit NUMERIC(30,12) NOT NULL CHECK (exit > 0),
  quantity NUMERIC(30,12) NOT NULL CHECK (quantity > 0),
  fees NUMERIC(30,12) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  pnl NUMERIC(30,12) NOT NULL,
  trade_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trades_user_date
ON trades(user_id, trade_date DESC);

ALTER TABLE trades
ADD COLUMN IF NOT EXISTS client_trade_id VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trades_user_client_id
ON trades(user_id, client_trade_id)
WHERE client_trade_id IS NOT NULL;

-- TradeGuard AI payments
CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(10,2) NOT NULL DEFAULT 20.00
    CHECK (amount = 20.00),
  currency VARCHAR(10) NOT NULL DEFAULT 'USDT'
    CHECK (currency = 'USDT'),
  network VARCHAR(20) NOT NULL DEFAULT 'TRC20'
    CHECK (network = 'TRC20'),
  txid VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by BIGINT REFERENCES users(id),
  review_note VARCHAR(500)
);

CREATE INDEX IF NOT EXISTS idx_payments_user_created
ON payments(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_status_created
ON payments(status, created_at ASC);

-- TradeGuard AI subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id BIGINT NOT NULL UNIQUE REFERENCES payments(id),
  plan VARCHAR(20) NOT NULL DEFAULT 'pro'
    CHECK (plan = 'pro'),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_expiry
ON subscriptions(user_id, expires_at DESC);

-- Verified TRON wallets linked to Telegram users
CREATE TABLE IF NOT EXISTS user_wallets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  wallet_address VARCHAR(64) NOT NULL UNIQUE,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Single-use wallet ownership signature challenges
CREATE TABLE IF NOT EXISTS wallet_challenges (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wallet_address VARCHAR(64) NOT NULL,
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_challenges_user_expiry
ON wallet_challenges(user_id, expires_at DESC);
