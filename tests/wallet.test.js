const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("public/js/payments.js", "utf8");
const start = source.indexOf("  function invalidateWallet(reason) {");
const end = source.indexOf("  function statusLabel(status) {");

assert.ok(start >= 0 && end > start, "Wallet functions not found");

const walletCode = source.slice(start, end);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(provider, apiHandler) {
  const nodes = {
    "#connectTronLink": { disabled: false, textContent: "Connect" },
    "#paymentForm button[type='submit']": { disabled: true },
    "#walletConnectionStatus": { textContent: "", dataset: {} }
  };

  const container = {
    querySelector(selector) {
      return nodes[selector];
    }
  };

  const context = {
    window: { tron: provider },
    container,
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
    api: apiHandler,
    console
  };

  vm.createContext(context);
  vm.runInContext(
    walletCode + `
      globalThis.runConnect = connectWallet;
      globalThis.watch = watchWallet;
      globalThis.state = () => ({
        busy, walletVerified, verifiedWalletAddress,
        connectingAddress, walletRevision
      });
    `,
    context
  );

  return { context, nodes };
}

function providerWith(address) {
  const handlers = {};
  const listenerCounts = {};
  return {
    handlers,
    listenerCounts,
    tronWeb: {
      defaultAddress: { base58: address },
      trx: {
        signMessageV2: async () => "fake-signature"
      }
    },
    on(event, callback) {
      listenerCounts[event] = (listenerCounts[event] || 0) + 1;
      handlers[event] = callback;
    },
    request: async () => [address]
  };
}

test("normal wallet connection verifies successfully", async () => {
  const address = "TTestWalletAddress";
  const provider = providerWith(address);

  const { context, nodes } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  await context.runConnect();

  assert.equal(context.state().walletVerified, true);
  assert.equal(context.state().verifiedWalletAddress, address);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, false);
});

test("account change during initial wallet request invalidates connection", async () => {
  const address = "TTestWalletAddress";
  const request = deferred();
  const provider = providerWith(address);
  provider.request = () => request.promise;

  const { context } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  const connecting = context.runConnect();

  provider.handlers.accountsChanged(["TOtherWalletAddress"]);
  request.resolve([address]);

  await connecting;

  assert.equal(context.state().walletVerified, false);
});

test("network change while signing prevents wallet verification", async () => {
  const address = "TTestWalletAddress";
  const signing = deferred();
  const provider = providerWith(address);
  provider.tronWeb.trx.signMessageV2 = () => signing.promise;

  const { context } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  const connecting = context.runConnect();

  while (!context.state().connectingAddress) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  provider.handlers.chainChanged("0x2");
  signing.resolve("fake-signature");

  await connecting;

  assert.equal(context.state().walletVerified, false);
});

test("wallet disconnect during signing prevents verification", async () => {
  const address = "TTestWalletAddress";
  const signing = deferred();
  const provider = providerWith(address);
  provider.tronWeb.trx.signMessageV2 = () => signing.promise;

  const { context, nodes } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  const connecting = context.runConnect();

  while (!context.state().connectingAddress) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  provider.handlers.disconnect();
  signing.resolve("fake-signature");

  await connecting;

  assert.equal(context.state().walletVerified, false);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, true);
});

test("rejected wallet signature does not verify the wallet", async () => {
  const address = "TTestWalletAddress";
  const provider = providerWith(address);

  provider.tronWeb.trx.signMessageV2 = async () => {
    throw new Error("User rejected the signature");
  };

  const { context, nodes } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  await context.runConnect();

  assert.equal(context.state().walletVerified, false);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, true);
});

test("account change after verification invalidates wallet", async () => {
  const address = "TTestWalletAddress";
  const provider = providerWith(address);

  const { context, nodes } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  await context.runConnect();
  assert.equal(context.state().walletVerified, true);

  provider.handlers.accountsChanged(["TOtherWalletAddress"]);

  assert.equal(context.state().walletVerified, false);
  assert.equal(context.state().verifiedWalletAddress, null);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, true);
});

test("same account event preserves wallet verification", async () => {
  const address = "TTestWalletAddress";
  const provider = providerWith(address);

  const { context, nodes } = setup(provider, async (url) => {
    if (url.endsWith("/challenge")) {
      return { message: "test challenge", challengeId: "test-id" };
    }
    return { walletAddress: address };
  });

  await context.runConnect();
  provider.handlers.accountsChanged([address]);

  assert.equal(context.state().walletVerified, true);
  assert.equal(context.state().verifiedWalletAddress, address);
  assert.equal(nodes["#paymentForm button[type='submit']"].disabled, false);
});

test("watching the same provider repeatedly does not duplicate listeners", () => {
  const provider = providerWith("TTestWalletAddress");
  const { context } = setup(provider, async () => ({}));

  context.watch(provider);
  context.watch(provider);
  context.watch(provider);

  assert.equal(provider.listenerCounts.accountsChanged, 1);
  assert.equal(provider.listenerCounts.chainChanged, 1);
  assert.equal(provider.listenerCounts.disconnect, 1);
});
