(() => {
  const main = document.querySelector("main");
  const journal = document.getElementById("journal");
  const calculator = document.getElementById("calculator");
  const pricing = document.getElementById("pricing");

  if (!main || !journal || !calculator || !pricing) return;
  if (document.querySelector(".bottom-nav")) return;

  const home = document.createElement("section");
  home.className = "app-view active";
  home.dataset.viewPanel = "home";

  const calcView = document.createElement("section");
  calcView.className = "app-view";
  calcView.dataset.viewPanel = "calculator";

  const journalView = journal;
  journalView.classList.add("app-view");
  journalView.dataset.viewPanel = "journal";

  const insights = document.createElement("section");
  insights.className = "app-view";
  insights.dataset.viewPanel = "insights";
  insights.innerHTML = `<h2 data-i18n="navInsights">${window.tradeguardLanguage?.t("navInsights") || "Analysis"}</h2>`;

  const settings = document.createElement("section");
  settings.className = "app-view";
  settings.dataset.viewPanel = "settings";

  const hero = main.querySelector(".hero");
  const features = main.querySelector(".features");
  const process = main.querySelector(".section-heading");

  [hero, features, process].forEach(el => {
    if (el) home.appendChild(el);
  });

  calcView.appendChild(calculator);

  const chartTitle = journal.querySelector('[data-i18n="chart"]');
  const stats = document.getElementById("jStats");
  const chart = document.getElementById("jChart");
  const coach = document.getElementById("jCoach");

  [stats, chartTitle, chart, coach].forEach(el => {
    if (el) insights.appendChild(el);
  });

  settings.appendChild(pricing);

  const walletSettings = document.createElement("section");
  walletSettings.id = "walletSettings";
  walletSettings.className = "card";
  walletSettings.style.marginTop = "18px";
  const walletTitle = document.createElement("h2");
  walletTitle.textContent = window.tradeguardLanguage?.t("navWallet") || "My Wallet";
  walletTitle.dataset.i18n = "navWallet";
  walletSettings.appendChild(walletTitle);
  settings.appendChild(walletSettings);

  const insightHeading = insights.querySelector("h2");
  if (insightHeading) insightHeading.dataset.i18n = "navInsights";

  main.replaceChildren(home, calcView, journalView, insights, settings);
  main.classList.add("app-main");

  const nav = document.createElement("nav");
  nav.className = "bottom-nav";
  nav.setAttribute("aria-label", "Main navigation");

  const items = [
    ["home", "navHome", "⌂"],
    ["calculator", "navCalculator", "⌗"],
    ["journal", "navJournal", "▤"],
    ["insights", "navInsights", "▥"],
    ["settings", "navSettings", "⚙"]
  ];

  items.forEach(([view, key, symbol]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-item";
    button.dataset.viewTarget = view;
    button.innerHTML =
      `<span class="nav-icon" aria-hidden="true">${symbol}</span>` +
      `<span data-i18n="${key}">${window.tradeguardLanguage?.t(key) || key}</span>`;
    button.addEventListener("click", () => showView(view));
    nav.appendChild(button);
  });

  document.body.appendChild(nav);

  function showView(view) {
    main.querySelectorAll("[data-view-panel]").forEach(panel => {
      panel.classList.toggle("active", panel.dataset.viewPanel === view);
    });

    nav.querySelectorAll(".nav-item").forEach(button => {
      const active = button.dataset.viewTarget === view;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll('a[href="#calculator"], a[href="#journal"]').forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      showView(link.getAttribute("href") === "#calculator" ? "calculator" : "journal");
    });
  });

  window.addEventListener("tradeguard:languagechange", () => {
    nav.querySelectorAll("[data-i18n]").forEach(el => {
      const key = el.dataset.i18n;
      if (window.tradeguardLanguage?.t) el.textContent = window.tradeguardLanguage.t(key);
    });
  });

  showView("home");
  window.dispatchEvent(new Event("tradeguard:navigation-ready"));
})();
