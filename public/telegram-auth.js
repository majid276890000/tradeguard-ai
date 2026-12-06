(() => {
  const status = document.getElementById("telegramStatus");

  function show(message) {
    if (status) status.textContent = message;
  }

  async function showSubscription(token) {
    try {
      const response = await fetch("/api/subscription/status", {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) throw new Error("Subscription check failed");

      const data = await response.json();

      if (data.permanent && data.active) {
        show("Connected to Telegram ✓ | Lifetime Premium");
      } else {
        show("Connected to Telegram ✓ | Free Plan");
      }
    } catch (error) {
      console.error("Subscription check failed:", error);
      show("Connected to Telegram ✓");
    }
  }

  async function startTelegramAuth() {
    const tg = window.Telegram?.WebApp;

    if (!tg) {
      show("Open inside Telegram");
      return;
    }

    tg.ready();
    tg.expand();

    const initData = tg.initData;

    if (!initData) {
      show("Waiting for Telegram login");
      return;
    }

    let token = sessionStorage.getItem("tradeguard_token");

    if (token) {
      try {
        const check = await fetch("/api/me", {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (check.ok) {
          await showSubscription(token);
          window.dispatchEvent(new Event("tradeguard:authenticated"));
          return;
        }
      } catch {}

      sessionStorage.removeItem("tradeguard_token");
      token = null;
    }

    show("Connecting to Telegram...");

    try {
      const response = await fetch("/api/auth/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData })
      });

      const data = await response.json();

      if (!response.ok || !data.token) {
        throw new Error(data.error || "Login failed");
      }

      sessionStorage.setItem("tradeguard_token", data.token);
      await showSubscription(data.token);
      window.dispatchEvent(new Event("tradeguard:authenticated"));
    } catch (error) {
      console.error("Telegram authentication error:", error);
      show("Telegram login failed");
    }
  }

  document.addEventListener("DOMContentLoaded", startTelegramAuth);
})();
