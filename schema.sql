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
