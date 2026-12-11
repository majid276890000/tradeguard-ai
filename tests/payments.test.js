const { test, before, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
process.env.SESSION_SECRET ||= "tradeguard-test-secret-only";
process.env.TELEGRAM_BOT_TOKEN ||= "test-token";

const { tronAddressToHex, verifyUsdtTrc20Payment } = require("../server");

const originalFetch = global.fetch;
const originalApiKey = process.env.TRONGRID_API_KEY;
const originalTreasury = process.env.TRON_WALLET_ADDRESS;

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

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

afterEach(() => {
  global.fetch = originalFetch;

  if (originalApiKey === undefined) delete process.env.TRONGRID_API_KEY;
  else process.env.TRONGRID_API_KEY = originalApiKey;

  if (originalTreasury === undefined) delete process.env.TRON_WALLET_ADDRESS;
  else process.env.TRON_WALLET_ADDRESS = originalTreasury;
});

test("converts a valid TRON address to hexadecimal", () => {
  const address = makeAddress();
  const hex = tronAddressToHex(address);

  assert.match(hex, /^41[0-9a-f]{40}$/);
});

test("rejects a TRON address with an invalid checksum", () => {
  const address = makeAddress();
  const replacement = address.endsWith("1") ? "2" : "1";
  const invalidAddress = address.slice(0, -1) + replacement;

  assert.throws(() => tronAddressToHex(invalidAddress));
});

test("rejects an invalid transaction ID without network access", async () => {
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress();

  global.fetch = async () => {
    throw new Error("Network must not be called");
  };

  const result = await verifyUsdtTrc20Payment("invalid-txid");

  assert.equal(result.status, "invalid");
});

test("returns unavailable when TRON configuration is missing", async () => {
  delete process.env.TRONGRID_API_KEY;
  process.env.TRON_WALLET_ADDRESS = makeAddress();

  global.fetch = async () => {
    throw new Error("Network must not be called");
  };

  const result = await verifyUsdtTrc20Payment("a".repeat(64));

  assert.equal(result.status, "unavailable");
});

test("returns unavailable when TronGrid request fails", async () => {
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress();

  global.fetch = async () => {
    throw new Error("Simulated network failure");
  };

  const result = await verifyUsdtTrc20Payment("a".repeat(64));

  assert.equal(result.status, "unavailable");
});


const USDT_CONTRACT = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const TRANSFER_TOPIC =
  "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

function makeMockPayment({ callAmount = 20000000n, logAmount = 20000000n,
  receiptResult = "SUCCESS" } = {}) {
  const txid = "b".repeat(64);
  const senderHex = tronAddressToHex(makeAddress(0x22));
  const treasuryHex = tronAddressToHex(makeAddress(0x11));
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
              callAmount.toString(16).padStart(64, "0")
          }
        }
      }]
    }
  };

  const receipt = {
    id: txid,
    result: receiptResult,
    receipt: { result: receiptResult },
    log: [{
      address: USDT_CONTRACT,
      topics: [TRANSFER_TOPIC, senderWord, recipientWord],
      data: logAmount.toString(16).padStart(64, "0")
    }]
  };

  return { txid, senderHex, treasuryHex, transaction, receipt };
}

function mockTronGrid(transaction, receipt) {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    const data = calls === 1 ? transaction : receipt;
    return { ok: true, json: async () => data };
  };
  return () => calls;
}

test("accepts an exact confirmed 20 USDT transfer", async () => {
  const fixture = makeMockPayment();
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  const getCalls = mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);

  assert.equal(result.status, "valid");
  assert.equal(result.senderAddress, require("tronweb").TronWeb.address.fromHex(fixture.senderHex));
  assert.equal(getCalls(), 2);
});

test("rejects a contract call with the wrong amount", async () => {
  const fixture = makeMockPayment({ callAmount: 10000000n });
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  const getCalls = mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);

  assert.equal(result.status, "invalid");
  assert.equal(getCalls(), 1);
});

test("rejects a receipt with the wrong transfer amount", async () => {
  const fixture = makeMockPayment({ logAmount: 10000000n });
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);

  assert.equal(result.status, "invalid");
});

test("rejects a failed transaction receipt", async () => {
  const fixture = makeMockPayment({ receiptResult: "FAILED" });
  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);

  assert.equal(result.status, "invalid");
});

test("rejects a transfer to a different destination", async () => {
  const fixture = makeMockPayment();
  fixture.receipt.log[0].topics[2] =
    tronAddressToHex(makeAddress(0x33)).slice(2).padStart(64, "0");

  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);
  assert.equal(result.status, "invalid");
});

test("rejects a transaction using a different contract", async () => {
  const fixture = makeMockPayment();
  fixture.transaction.raw_data.contract[0].parameter.value.contract_address =
    "41" + "b".repeat(40);

  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);
  assert.equal(result.status, "invalid");
});

test("rejects when transfer log sender differs from contract caller", async () => {
  const fixture = makeMockPayment();
  fixture.receipt.log[0].topics[1] =
    tronAddressToHex(makeAddress(0x33)).slice(2).padStart(64, "0");

  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);
  assert.equal(result.status, "invalid");
});

test("rejects a transaction whose returned ID does not match", async () => {
  const fixture = makeMockPayment();
  fixture.transaction.txID = "c".repeat(64);

  process.env.TRONGRID_API_KEY = "test-key";
  process.env.TRON_WALLET_ADDRESS = makeAddress(0x11);
  mockTronGrid(fixture.transaction, fixture.receipt);

  const result = await verifyUsdtTrc20Payment(fixture.txid);
  assert.equal(result.status, "invalid");
});
