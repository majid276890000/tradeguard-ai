(() => {
  const token = () => sessionStorage.getItem("tradeguard_token");
  const isFa = () => document.documentElement.lang === "fa";
  const t = (en, fa) => isFa() ? fa : en;

  let container;
  let config;
  let busy = false;
  let walletVerified = false;
  let verifiedWalletAddress = null;
  let connectingAddress = null;
  let pendingAccountChange = null;
  let observedProvider = null;
  let walletRevision = 0;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function message(text, type = "") {
    const box = container.querySelector("#paymentMessage");
    box.textContent = text;
    box.dataset.type = type;
  }

  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token()}`,
        ...(options.headers || {})
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }

    return data;
  }

  function renderShell() {
    const pro = document.getElementById("walletSettings");
    if (!pro) return;

    const existingPanel = document.getElementById("paymentPanel");
    if (existingPanel) {
      container = existingPanel;
      return;
    }

    const panel = element("div", "", "");
    panel.id = "paymentPanel";
    panel.style.cssText = "margin-top:18px;text-align:start";

    const heading = element("h3", t("Upgrade to Pro", "ارتقا به اشتراک حرفه‌ای"));
    const price = element("p", t("20 USDT · 90 days", "۲۰ تتر · ۹۰ روز"));
    price.id = "paymentPrice";
    const network = element("p", t("Network: TRON (TRC20)", "شبکه: ترون (TRC20)"));
    network.id = "paymentNetwork";
    const instructions = element(
      "p",
      t(
        "Send exactly 20 USDT to this address. After the transfer is confirmed, submit your transaction ID (TXID).",
        "دقیقاً ۲۰ تتر به این آدرس ارسال کن. پس از تأیید انتقال، شناسه تراکنش (TXID) را ثبت کن."
      )
    );
    instructions.id = "paymentInstructions";

    const walletLabel = element("label", t("Payment wallet address", "آدرس کیف پول پرداخت"));
    walletLabel.id = "paymentWalletLabel";
    walletLabel.htmlFor = "paymentWallet";

    const walletRow = element("div");
    walletRow.id = "paymentWalletRow";
    walletRow.style.cssText = "display:flex;gap:8px;align-items:stretch;flex-wrap:wrap";

    const wallet = element("input");
    wallet.id = "paymentWallet";
    wallet.readOnly = true;
    wallet.dir = "ltr";
    wallet.style.cssText = "flex:1;min-width:180px;font-size:12px";

    const copy = element("button", t("Copy address", "کپی آدرس"));
    copy.type = "button";
    copy.addEventListener("click", async () => {
      if (!config?.walletAddress) return;
      try {
        await navigator.clipboard.writeText(config.walletAddress);
        message(t("Wallet address copied.", "آدرس کیف پول کپی شد."), "success");
      } catch {
        wallet.select();
        message(t("Select and copy the address manually.", "آدرس را انتخاب و دستی کپی کن."), "error");
      }
    });

    walletRow.append(wallet, copy);

    const warning = element(
      "p",
      t(
        "Only USDT on TRON (TRC20) is accepted. Sending another asset or network may result in permanent loss.",
        "فقط تتر روی شبکه ترون (TRC20) پذیرفته می‌شود. ارسال دارایی یا شبکه دیگر ممکن است باعث از دست رفتن دارایی شود."
      )
    );
    warning.className = "muted";
    warning.id = "paymentWarning";

    const form = element("form");
    form.id = "paymentForm";
    form.style.cssText = "margin-top:14px";

    const txLabel = element("label", "TXID");
    txLabel.htmlFor = "paymentTxid";

    const txid = element("input");
    txid.id = "paymentTxid";
    txid.name = "txid";
    txid.type = "text";
    txid.dir = "ltr";
    txid.autocomplete = "off";
    txid.spellcheck = false;
    txid.required = true;
    txid.minLength = 64;
    txid.maxLength = 64;
    txid.pattern = "[A-Fa-f0-9]{64}";
    txid.placeholder = t("64-character transaction ID", "شناسه ۶۴ کاراکتری تراکنش");

    const submit = element("button", t("Submit TXID", "ثبت شناسه تراکنش"));
    submit.type = "submit";
    submit.style.marginTop = "10px";

    form.append(txLabel, txid, submit);

    const status = element("p");
    status.id = "paymentMessage";
    status.setAttribute("role", "status");
    status.style.cssText = "margin-top:10px;overflow-wrap:anywhere";

    const historyTitle = element("h3", t("Payment history", "تاریخچه پرداخت"));
    historyTitle.style.marginTop = "22px";
    historyTitle.id = "paymentHistoryTitle";

    const history = element("div");
    history.id = "paymentHistory";

    const walletInputLabel = element("label", t("Your TRON wallet address", "آدرس کیف پول ترون شما"));
    walletInputLabel.htmlFor = "walletAddressInput";
    const walletAddressInput = element("input");
    walletAddressInput.id = "walletAddressInput";
    walletAddressInput.type = "text";
    walletAddressInput.dir = "ltr";
    walletAddressInput.autocomplete = "off";
    walletAddressInput.spellcheck = false;
    walletAddressInput.placeholder = "T...";
    walletAddressInput.style.cssText = "width:100%;margin-bottom:10px";

    const walletStatus = element(
      "p",
      t("Wallet not verified", "کیف پول تأیید نشده است")
    );
    walletStatus.id = "walletConnectionStatus";
    walletStatus.setAttribute("role", "status");
    walletStatus.style.cssText = "overflow-wrap:anywhere;direction:ltr";

    const connectButton = element(
      "button",
      t("Connect and verify TronLink", "اتصال و تأیید کیف پول ترون‌لینک")
    );
    connectButton.type = "button";
    connectButton.id = "connectTronLink";
    connectButton.style.marginBottom = "12px";

    submit.disabled = true;

    panel.append(
      heading, price, network, instructions,
      walletLabel, walletRow, warning,
      walletInputLabel, walletAddressInput, walletStatus, connectButton, form,
      status, historyTitle, history
    );

    pro.append(panel);
    container = panel;

    form.addEventListener("submit", submitPayment);
    connectButton.addEventListener("click", connectWallet);
  }

  function invalidateWallet(reason) {
    walletRevision++;
    walletVerified = false;
    verifiedWalletAddress = null;

    const submit = container?.querySelector("#paymentForm button[type='submit']");
    const status = container?.querySelector("#walletConnectionStatus");
    const connect = container?.querySelector("#connectTronLink");

    if (submit) submit.disabled = true;

    if (status) {
      status.textContent = reason;
      delete status.dataset.type;
    }

    if (connect) {
      connect.disabled = busy;
      connect.textContent = t(
        "Connect and verify TronLink",
        "اتصال و تأیید کیف پول ترون‌لینک"
      );
    }
  }

  function watchWallet(provider) {
    if (!provider || typeof provider.on !== "function" ||
        observedProvider === provider) return;

    observedProvider = provider;

    provider.on("accountsChanged", (accounts) => {
      const currentAddress =
        Array.isArray(accounts) && accounts.length ? accounts[0] : null;

      if (busy && !connectingAddress && !verifiedWalletAddress) {
        pendingAccountChange = currentAddress;
        if (!currentAddress) {
          invalidateWallet(t(
            "Wallet account changed. Reconnect and verify the registered wallet.",
            "حساب کیف پول تغییر کرد. کیف پول ثبت‌شده را دوباره متصل و تأیید کن."
          ));
        }
        return;
      }

      const expectedAddress = connectingAddress || verifiedWalletAddress;
      if (!currentAddress || (expectedAddress && currentAddress !== expectedAddress)) {
        invalidateWallet(t(
          "Wallet account changed. Reconnect and verify the registered wallet.",
          "حساب کیف پول تغییر کرد. کیف پول ثبت‌شده را دوباره متصل و تأیید کن."
        ));
      }
    });

    provider.on("chainChanged", () => {
      invalidateWallet(t(
        "Network changed. Reconnect and verify your wallet again.",
        "شبکه تغییر کرد. کیف پول را دوباره متصل و تأیید کن."
      ));
    });

    provider.on("disconnect", () => {
      invalidateWallet(t(
        "Wallet disconnected. Reconnect and verify it again.",
        "کیف پول قطع شد. دوباره آن را متصل و تأیید کن."
      ));
    });
  }

  function assertWalletUnchanged(provider, address, revision) {
    if (
      walletRevision !== revision ||
      provider?.tronWeb?.defaultAddress?.base58 !== address
    ) {
      throw new Error(t(
        "Wallet account or network changed. Please reconnect and verify again.",
        "حساب کیف پول یا شبکه تغییر کرده است. دوباره متصل و تأیید کن."
      ));
    }
  }

  async function connectWallet() {
    if (busy) return;

    const button = container.querySelector("#connectTronLink");
    const submit = container.querySelector("#paymentForm button[type='submit']");
    const status = container.querySelector("#walletConnectionStatus");
    const addressInput = container.querySelector("#walletAddressInput");
    const pendingAddress = sessionStorage.getItem("tradeguard_pending_wallet_address");

    busy = true;
    button.disabled = true;
    submit.disabled = true;

    try {
      if (pendingAddress) {
        const account = await api("/api/me");
        if (
          account.wallet?.connected &&
          account.wallet.address === pendingAddress
        ) {
          walletVerified = true;
          verifiedWalletAddress = account.wallet.address;
          sessionStorage.removeItem("tradeguard_pending_wallet_address");
          status.textContent = t(
            "Verified wallet: " + verifiedWalletAddress,
            "کیف پول تأییدشده: " + verifiedWalletAddress
          );
          status.dataset.type = "success";
          button.textContent = t("Wallet verified", "کیف پول تأیید شد");
          message(
            t("Wallet ownership verified successfully.", "مالکیت کیف پول با موفقیت تأیید شد."),
            "success"
          );
          submit.disabled = false;
          return;
        }

        if (account.wallet?.connected) {
          throw new Error(t(
            "A different wallet is already linked to this account.",
            "یک کیف پول دیگر قبلاً به این حساب متصل شده است."
          ));
        }

        addressInput.value = pendingAddress;
        sessionStorage.removeItem("tradeguard_pending_wallet_address");
      }

      const address = addressInput.value.trim();
      if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
        throw new Error(t(
          "Enter a valid TRON wallet address.",
          "یک آدرس معتبر کیف پول ترون وارد کن."
        ));
      }

      const challenge = await api("/api/wallet/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address })
      });

      sessionStorage.setItem("tradeguard_pending_wallet_address", address);

      const request = {
        url: "https://tradeguard-ai-up5z.onrender.com/",
        callbackUrl: "https://tradeguard-ai-up5z.onrender.com/api/wallet/tronlink-callback",
        dappName: "TradeGuard AI",
        protocol: "TronLink",
        version: "1.0",
        chainId: "0x2b6653dc",
        action: "sign",
        actionId: challenge.challengeId,
        loginAddress: address,
        signType: "signStr",
        message: challenge.message
      };

      const deepLink =
        "tronlinkoutside://pull.activity?param=" +
        encodeURIComponent(JSON.stringify(request));

      status.textContent = t(
        "Approve the message in TronLink. No transfer will be made. Return here and check verification.",
        "پیام را در ترون‌لینک امضا کن. هیچ انتقالی انجام نمی‌شود. سپس به اینجا برگرد و تأیید را بررسی کن."
      );
      button.textContent = t("Check verification", "بررسی تأیید");
      const link = document.createElement("a");
      link.href = deepLink;
      link.target = "_blank";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      const errorText = error.message || t("Wallet verification failed.", "تأیید کیف پول ناموفق بود.");
      status.textContent = errorText;
      status.dataset.type = "error";
      message(errorText, "error");
      console.error("Wallet connection failed:", error);
      button.textContent = t("Try again", "تلاش دوباره");
    } finally {
      busy = false;
      button.disabled = false;
    }
  }

  function statusLabel(status) {
    const labels = {
      pending: t("Pending review", "در انتظار بررسی"),
      approved: t("Approved", "تأییدشده"),
      rejected: t("Rejected", "ردشده")
    };
    return labels[status] || status;
  }

  async function loadHistory() {
    const history = container.querySelector("#paymentHistory");
    history.replaceChildren();

    const data = await api("/api/payments/mine");

    if (!data.payments?.length) {
      history.append(element("p", t("No payments submitted yet.", "هنوز پرداختی ثبت نکرده‌ای.")));
      return;
    }

    for (const payment of data.payments) {
      const row = element("div");
      row.style.cssText = "padding:10px;margin:8px 0;border:1px solid rgba(255,255,255,.2);border-radius:10px";

      const amount = element("strong", `${payment.amount} ${payment.currency}`);
      const status = element("p", statusLabel(payment.status));
      const date = element("small", new Date(payment.created_at).toLocaleString());
      const tx = element("small", `TXID: ${payment.txid}`);
      tx.style.cssText = "display:block;overflow-wrap:anywhere;direction:ltr;text-align:left";

      row.append(amount, status, date, tx);
      history.append(row);
    }
  }

  async function submitPayment(event) {
    event.preventDefault();
    if (busy) return;

    if (!walletVerified || !verifiedWalletAddress) {
      invalidateWallet("Wallet changed. Please reconnect and verify again.");
      message(
        t("Wallet verification is required before payment.", "پیش از پرداخت باید کیف پول را دوباره تأیید کنی."),
        "error"
      );
      return;
    }

    const input = container.querySelector("#paymentTxid");
    const submit = container.querySelector('button[type="submit"]');
    const txid = input.value.trim();

    if (!/^[a-fA-F0-9]{64}$/.test(txid)) {
      message(t("Enter a valid 64-character TXID.", "شناسه تراکنش باید دقیقاً ۶۴ کاراکتر هگزادسیمال باشد."), "error");
      return;
    }

    busy = true;
    submit.disabled = true;

    try {
      await api("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txid })
      });

      input.value = "";
      message(
        t("TXID submitted. Your payment is awaiting verification and owner review.", "شناسه ثبت شد. پرداخت در انتظار بررسی تراکنش و تأیید مالک است."),
        "success"
      );
      await loadHistory();
      await initializeAdminPanel(account.isOwner);
    } catch (error) {
      message(error.message, "error");
    } finally {
      busy = false;
      submit.disabled = !(walletVerified && verifiedWalletAddress);
    }
  }


  async function initializeAdminPanel(isOwner) {
    const old = container?.querySelector("#adminPaymentPanel");
    old?.remove();
    if (!isOwner || !container) return;

    const panel = element("section");
    panel.id = "adminPaymentPanel";
    panel.style.cssText = "margin-top:24px;padding:14px;border:1px solid #31516b;border-radius:12px";

    const title = element("h3", t("Pending payment approvals", "پرداخت‌های در انتظار تأیید"));
    const status = element("p");
    status.setAttribute("role", "status");

    const refresh = element("button", t("Refresh list", "به‌روزرسانی فهرست"));
    refresh.type = "button";

    const list = element("div");
    panel.append(title, refresh, status, list);
    container.append(panel);

    async function loadPending() {
      refresh.disabled = true;
      status.textContent = t("Loading...", "در حال بارگذاری...");
      list.replaceChildren();

      try {
        const data = await api("/api/admin/payments/pending");
        const payments = Array.isArray(data.payments) ? data.payments : [];

        if (!payments.length) {
          status.textContent = t("No pending payments.", "پرداخت در انتظاری وجود ندارد.");
          return;
        }

        status.textContent = t(
          `${payments.length} pending payment(s).`,
          `${payments.length} پرداخت در انتظار بررسی است.`
        );

        for (const payment of payments) {
          const card = element("article");
          card.style.cssText = "padding:12px;margin-top:12px;border:1px solid #456;border-radius:9px;overflow-wrap:anywhere";

          const details = [
            `ID: ${payment.id}`,
            `Telegram: ${payment.telegram_id}`,
            `Amount: ${payment.amount} ${payment.currency}`,
            `Network: ${payment.network}`,
            `TXID: ${payment.txid}`,
            `Date: ${payment.created_at}`
          ];

          for (const line of details) {
            const row = element("p", line);
            row.style.cssText = "margin:5px 0;direction:ltr;text-align:left";
            card.append(row);
          }

          const approve = element("button", t("Approve", "تأیید پرداخت"));
          approve.type = "button";
          approve.style.marginRight = "8px";

          const reject = element("button", t("Reject", "رد پرداخت"));
          reject.type = "button";

          approve.addEventListener("click", async () => {
            if (!window.confirm(t(
              "Approve this payment? The server will verify it on-chain.",
              "این پرداخت تأیید شود؟ سرور دوباره آن را روی شبکه بررسی می‌کند."
            ))) return;

            approve.disabled = true;
            reject.disabled = true;
            try {
              await api(`/api/admin/payments/${encodeURIComponent(payment.id)}/approve`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({})
              });
              status.textContent = t("Payment approved and subscription activated.", "پرداخت تأیید و اشتراک فعال شد.");
              await loadPending();
            } catch (error) {
              status.textContent = error.message;
              approve.disabled = false;
              reject.disabled = false;
            }
          });

          reject.addEventListener("click", async () => {
            const note = window.prompt(t(
              "Reason for rejection (optional):",
              "دلیل رد پرداخت (اختیاری):"
            ));
            if (note === null) return;

            if (!window.confirm(t("Reject this payment?", "این پرداخت رد شود؟"))) return;

            approve.disabled = true;
            reject.disabled = true;
            try {
              await api(`/api/admin/payments/${encodeURIComponent(payment.id)}/reject`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ note })
              });
              status.textContent = t("Payment rejected.", "پرداخت رد شد.");
              await loadPending();
            } catch (error) {
              status.textContent = error.message;
              approve.disabled = false;
              reject.disabled = false;
            }
          });

          card.append(approve, reject);
          list.append(card);
        }
      } catch (error) {
        status.textContent = error.message || t("Could not load payments.", "بارگذاری پرداخت‌ها ناموفق بود.");
      } finally {
        refresh.disabled = false;
      }
    }

    refresh.addEventListener("click", loadPending);
    await loadPending();
  }

  async function initialize() {
    renderShell();
    if (!container) return;

    if (!token()) {
      message(
        t("Please open the app through Telegram and sign in.", "لطفاً برنامه را از طریق تلگرام باز کن و وارد حساب شو."),
        "error"
      );
      return;
    }

    try {
      const subscription = await api("/api/subscription/status");

      if (subscription.permanent && subscription.active) {
        const account = await api("/api/me");
        const walletStatus = container.querySelector("#walletConnectionStatus");
        const connectButton = container.querySelector("#connectTronLink");
        const provider = window.tron;
        watchWallet(provider);
        const pendingAddress = sessionStorage.getItem("tradeguard_pending_wallet_address");
        walletVerified = Boolean(
          account.wallet?.connected &&
          (!pendingAddress || pendingAddress === account.wallet.address)
        );
        verifiedWalletAddress = walletVerified ? account.wallet.address : null;
        if (walletVerified) {
          sessionStorage.removeItem("tradeguard_pending_wallet_address");
        }

        walletStatus.textContent = walletVerified
          ? t("Verified wallet: " + account.wallet.address, "کیف پول تأییدشده: " + account.wallet.address)
          : t("Wallet not verified. Connect and verify TronLink.", "کیف پول تأیید نشده است. ترون‌لینک را متصل و تأیید کن.");

        connectButton.disabled = walletVerified;
        connectButton.textContent = walletVerified
          ? t("Wallet already verified", "کیف پول قبلاً تأیید شده است")
          : t("Connect and verify TronLink", "اتصال و تأیید کیف پول ترون‌لینک");

        container.querySelectorAll(
          "#paymentPrice, #paymentNetwork, #paymentInstructions, #paymentWalletLabel, #paymentWalletRow, #paymentWarning, #paymentForm, #paymentHistoryTitle, #paymentHistory"
        ).forEach(node => {
          node.hidden = true;
          node.style.display = "none";
        });

        container.querySelector("h3").textContent = t("Lifetime access", "دسترسی دائمی");

        let note = container.querySelector("#ownerLifetimeNote");
        if (!note) {
          note = element("p");
          note.id = "ownerLifetimeNote";
          container.insertBefore(note, walletStatus);
        }
        note.textContent = t(
          "Your owner account has lifetime Pro access.",
          "حساب مالک دارای دسترسی دائمی حرفه‌ای است."
        );
        await initializeAdminPanel(account.isOwner);
        return;
      }

      config = await api("/api/payments/config");

      const account = await api("/api/me");
      const walletStatus = container.querySelector("#walletConnectionStatus");
      const connectButton = container.querySelector("#connectTronLink");
      const submitButton = container.querySelector("#paymentForm button[type='submit']");

      const provider = window.tron;
        watchWallet(provider);
        const pendingAddress = sessionStorage.getItem("tradeguard_pending_wallet_address");
        walletVerified = Boolean(
          account.wallet?.connected &&
          (!pendingAddress || pendingAddress === account.wallet.address)
        );
        verifiedWalletAddress = walletVerified ? account.wallet.address : null;
        if (walletVerified) {
          sessionStorage.removeItem("tradeguard_pending_wallet_address");
        }

      if (walletVerified) {
        walletStatus.textContent = t(
          "Verified wallet: " + account.wallet.address,
          "کیف پول تأییدشده: " + account.wallet.address
        );
        walletStatus.dataset.type = "success";
        submitButton.disabled = false;
        connectButton.textContent = t("Wallet already verified", "کیف پول قبلاً تأیید شده است");
        connectButton.disabled = true;
      } else {
        walletStatus.textContent = t(
          account.wallet?.connected
            ? "Open TronLink and select your registered wallet, then verify it again."
            : "Connect and verify your wallet before submitting a TXID.",
          account.wallet?.connected
            ? "ترون‌لینک را باز کن، کیف پول ثبت‌شده را انتخاب و دوباره تأیید کن."
            : "برای ثبت شناسه تراکنش، ابتدا کیف پولت را متصل و تأیید کن."
        );
        submitButton.disabled = true;
        connectButton.disabled = false;
      }

      container.querySelector("#paymentWallet").value = config.walletAddress;
      container.querySelector("h3").textContent =
        t("Upgrade to Pro", "ارتقا به اشتراک حرفه‌ای");

      if (subscription.active && subscription.plan === "pro") {
        message(
          t("Your Pro subscription is active.", "اشتراک حرفه‌ای شما فعال است."),
          "success"
        );
      }

      await loadHistory();
    } catch (error) {
      message(
        t("Payment information could not be loaded. Please try again later.", "اطلاعات پرداخت بارگذاری نشد. لطفاً بعداً دوباره تلاش کن."),
        "error"
      );
      console.error("Payment initialization failed:", error.message);
    }
  }

  window.addEventListener("tradeguard:authenticated", initialize);
  window.addEventListener("tradeguard:navigation-ready", initialize);
  window.addEventListener("tradeguard:languagechange", () => {
    if (token()) {
      document.getElementById("paymentPanel")?.remove();
      container = null;
      initialize();
    }
  });
})();
