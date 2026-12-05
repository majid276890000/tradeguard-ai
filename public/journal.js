(() => {
  const KEY = "tradeguard_journal_v1";
  const $ = id => document.getElementById(id);

  function loadTrades() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(data) ? data.filter(t =>
        t && Number.isFinite(t.pnl) && Number.isFinite(t.entry) &&
        Number.isFinite(t.exit) && Number.isFinite(t.qty)
      ) : [];
    } catch {
      return [];
    }
  }

  let trades = loadTrades();

  function saveTrades() {
    try {
      localStorage.setItem(KEY, JSON.stringify(trades));
      return true;
    } catch {
      $("jMessage").textContent = "Could not save data in this browser.";
      return false;
    }
  }

  function addText(parent, tag, value) {
    const el = document.createElement(tag);
    el.textContent = value;
    parent.appendChild(el);
    return el;
  }

  function render() {
    const history = $("jHistory");
    history.replaceChildren();

    const total = trades.reduce((s,t) => s+t.pnl, 0);
    const wins = trades.filter(t => t.pnl > 0);
    const losses = trades.filter(t => t.pnl < 0);
    const grossWins = wins.reduce((s,t) => s+t.pnl, 0);
    const grossLosses = Math.abs(losses.reduce((s,t) => s+t.pnl, 0));
    const winRate = trades.length ? wins.length / trades.length * 100 : 0;
    const avgWin = wins.length ? grossWins / wins.length : 0;
    const avgLoss = losses.length ? grossLosses / losses.length : 0;
    const factor = grossLosses ? grossWins / grossLosses : null;

    let losingStreak = 0;
    for (const trade of trades) {
      if (trade.pnl < 0) losingStreak++;
      else break;
    }

    $("jStats").replaceChildren();

    const metrics = [
      ["Total trades", trades.length],
      ["Net P&L", total.toFixed(2) + " USDT"],
      ["Win rate", winRate.toFixed(1) + "%"],
      ["Average win", avgWin.toFixed(2) + " USDT"],
      ["Average loss", avgLoss.toFixed(2) + " USDT"],
      ["Profit factor", factor === null ? (grossWins ? "N/A" : "0") : factor.toFixed(2)],
      ["Current losing streak", losingStreak]
    ];

    metrics.forEach(([label,value]) => {
      const card = document.createElement("div");
      card.className = "card";
      card.style.padding = "13px";
      card.style.margin = "7px 0";
      addText(card, "div", label).className = "muted";
      addText(card, "div", String(value)).className = "stat";
      $("jStats").appendChild(card);
    });

    $("jCoach").replaceChildren();
    addText($("jCoach"), "h3", "TradeGuard Coach");
    addText($("jCoach"), "p",
      "Rule-based analysis of your recorded trades. This is not a generative AI assessment.");

    const warnings = [];
    if (!trades.length) {
      warnings.push("Record trades to receive performance insights.");
    } else {
      if (total < 0) warnings.push("Your recorded net P&L is negative. Review your risk limits.");
      if (winRate < 40 && trades.length >= 5)
        warnings.push("Your win rate is below 40%. Review your entry strategy.");
      if (losingStreak >= 3)
        warnings.push("You have at least three consecutive losses. Consider pausing and reviewing your plan.");
      if (avgLoss > avgWin && wins.length && losses.length)
        warnings.push("Your average loss is larger than your average win.");
      if (!warnings.length)
        warnings.push("No major rule-based warning detected. Continue following your trading plan.");
    }

    warnings.forEach(w => addText($("jCoach"), "p", "• " + w));

    if (!trades.length) {
      addText(history, "p", "No trades recorded yet.");
      return;
    }

    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse;min-width:650px";
    const head = document.createElement("tr");

    ["Date","Market","Side","Entry","Exit","Quantity","Net P&L","Action"]
      .forEach(label => {
        const th = addText(head, "th", label);
        th.style.cssText = "padding:10px;text-align:left;border-bottom:1px solid #35415e";
      });

    table.appendChild(head);

    trades.forEach(trade => {
      const row = document.createElement("tr");
      const values = [
        new Date(trade.date).toLocaleDateString(),
        trade.market, trade.side, trade.entry, trade.exit,
        trade.qty, trade.pnl.toFixed(2) + " USDT"
      ];

      values.forEach(value => {
        const cell = addText(row, "td", String(value));
        cell.style.cssText = "padding:10px;border-bottom:1px solid #27334e";
      });

      const action = document.createElement("td");
      action.style.padding = "10px";
      const button = addText(action, "button", "Delete");
      button.style.cssText = "width:auto;background:#ef7777;padding:8px";
      button.addEventListener("click", () => {
        trades = trades.filter(t => t.id !== trade.id);
        if (saveTrades()) render();
      });
      row.appendChild(action);
      table.appendChild(row);
    });

    history.appendChild(table);
  }

  $("jSave").addEventListener("click", () => {
    const market = $("jMarket").value;
    const side = $("jSide").value;
    const entry = Number($("jEntry").value);
    const exit = Number($("jExit").value);
    const qty = Number($("jQty").value);
    const fees = Number($("jFees").value);

    if (![entry,exit,qty,fees].every(Number.isFinite) ||
        entry <= 0 || exit <= 0 || qty <= 0 || fees < 0) {
      $("jMessage").textContent = "Enter valid prices, quantity and fees.";
      return;
    }

    const gross = (exit-entry)*qty*(side === "Long" ? 1 : -1);
    const pnl = gross-fees;

    const trade = {
      id: Date.now().toString()+Math.random().toString(16).slice(2),
      date: new Date().toISOString(),
      market,side,entry,exit,qty,fees,pnl
    };

    trades.unshift(trade);
    if (!saveTrades()) {
      trades.shift();
      return;
    }

    $("jMessage").textContent = "Trade saved. Net P&L: " + pnl.toFixed(2) + " USDT";
    ["jEntry","jExit","jQty"].forEach(id => $(id).value = "");
    $("jFees").value = "0";
    render();
  });

  render();
})();
