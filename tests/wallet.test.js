const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("public/js/payments.js", "utf8");
const start = source.indexOf("  function invalidateWallet(reason) {");
const end = source.indexOf("  function statusLabel(status) {");

assert.ok(start >= 0 && end > start, "Wallet functions not found");

const walletCode = source.slice(start, end);

function setup(apiHandler, pendingAddress = null) {
  const storage = new Map();
  if (pendingAddress) {
    storage.set("tradeguard_pending_wallet_address", pendingAddress);
  }

  const nodes = {
    "#connectTronLink": { disabled: false, textContent: "Connect" },
    "#paymentForm button[type='submit']": { disabled: true },
    "#walletConnectionStatus": { textContent: "", dataset: {} },
    "#walletAddressInput": { value: "" }
  };

  const context = {
    window: { location: { href: "" } },
    document: {
      createElement: () => ({
        href: "",
        click() { context.openedDeepLink = this.href; },
        remove() {}
      }),
      body: { appendChild() {} }
    },
    openedDeepLink: "",
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key)
    },
    container: {
      querySelector: (selector) => nodes[selector]
    },
    busy: false,
    walletVerified: false,
    verifiedWalletAddress: null,
    connectingAddress: null,
    pendingAccountChange: null,
    observedProvider: null,
    walletRevision: 0,
    t: (en) => en,
    message: (text, type) => {
      context.lastMessage = { text, type };
    },
    api: apiHandler
  };

  vm.createContext(context);
  vm.runInContext(walletCode + `
    globalThis.runConnect = connectWallet;
    globalThis.watch = watchWallet;
    globalThis.state = () => ({
      busy, walletVerified, verifiedWalletAddress, walletRevision
    });
  `, context);

  return { context, nodes, storage };
}

const address = "T" + "A".repeat(33);

test("rejects an invalid TRON address", async () => {
  let apiCalled = false;
  const { context } = setup(async () => {
    apiCalled = true;
    return {};
  });

  context.runConnect = context.runConnect;
  context.container.querySelector("#walletAddressInput").value = "invalid";

  await context.runConnect();

  assert.equal(apiCalled, false);
  assert.equal(context.state().walletVerified, false);
  assert.equal(context.lastMessage.type, "error");
});

test("creates a TronLink deep link with the server challenge", async () => {
  const { context, nodes, storage } = setup(async (url) => {
    assert.equal(url, "/api/wallet/challenge");
    return {
      challengeId: "test-challenge-id",
      message: "Sign this ownership challenge"
    };
  });

  nodes["#walletAddressInput"].value = address;

  await context.runConnect();

  assert.equal(storage.get("tradeguard_pending_wallet_address"), address);
  assert.equal(context.state().walletVerified, false);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, true);
  assert.ok(context.openedDeepLink.startsWith("tronlinkoutside://"));

  const encoded = context.openedDeepLink.split("param=")[1];
  const request = JSON.parse(decodeURIComponent(encoded));

  assert.equal(request.action, "sign");
  assert.equal(request.actionId, "test-challenge-id");
  assert.equal(request.loginAddress, address);
  assert.equal(request.signType, "signStr");
  assert.equal(request.message, "Sign this ownership challenge");
  assert.equal(request.chainId, "0x2b6653dc");
});

test("enables wallet only after server confirms ownership", async () => {
  const { context, nodes, storage } = setup(
    async (url) => {
      assert.equal(url, "/api/me");
      return { wallet: { connected: true, address } };
    },
    address
  );

  await context.runConnect();

  assert.equal(context.state().walletVerified, true);
  assert.equal(context.state().verifiedWalletAddress, address);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, false);
  assert.equal(storage.has("tradeguard_pending_wallet_address"), false);
});

test("does not verify a wallet when server address does not match", async () => {
  const { context, nodes, storage } = setup(
    async () => ({
      wallet: { connected: true, address: "T" + "B".repeat(33) }
    }),
    address
  );

  await context.runConnect();

  assert.equal(context.state().walletVerified, false);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, true);
  assert.equal(storage.get("tradeguard_pending_wallet_address"), address);
});

test("watching the same provider repeatedly does not duplicate listeners", () => {
  const handlers = {};
  const counts = {};
  const provider = {
    on(event, callback) {
      counts[event] = (counts[event] || 0) + 1;
      handlers[event] = callback;
    }
  };

  const { context } = setup(async () => ({}));

  context.watch(provider);
  context.watch(provider);
  context.watch(provider);

  assert.equal(counts.accountsChanged, 1);
  assert.equal(counts.chainChanged, 1);
  assert.equal(counts.disconnect, 1);
});
