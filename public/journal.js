(() => {
  const KEY = "tradeguard_journal_v1";
  const $ = id => document.getElementById(id);

  function loadTrades() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(data) ? data : [];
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

  function render() {
    const history = $("jHistory");
    history.replaceChildren();

    const total = trades.reduce((sum, trade) => sum + trade.pnl, 0);
    const wins = trades.filter(t => t.pnl > 0).length;

    $("jStats").textContent =
      `Trades: ${trades.length} | Wins: ${wins} | Net P&L: ${total.toFixed(2)} USDT`;

    if (!trades.length) {
      history.textContent = "No trades recorded yet.";
      return;
    }

    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse;min-width:650px";

    const headers = ["Date", "Market", "Side", "Entry", "Exit", "Quantity", "Net P&L", "Action"];
    const head = document.createElement("tr");

    headers.forEach(label => {
      const th = document.createElement("th");
      th.textContent = label;
      th.style.cssText = "padding:10px;text-align:left;border-bottom:1px solid #35415e";
      head.appendChild(th);
    });

    table.appendChild(head);

    trades.forEach(trade => {
      const row = document.createElement("tr");
      const values = [
        new Date(trade.date).toLocaleDateString(),
        trade.market,
        trade.side,
        trade.entry,
        trade.exit,
        trade.qty,
        trade.pnl.toFixed(2) + " USDT"
      ];

      values.forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        cell.style.cssText = "padding:10px;border-bottom:1px solid #27334e";
        row.appendChild(cell);
      });

      const action = document.createElement("td");
      action.style.padding = "10px";

      const button = document.createElement("button");
      button.textContent = "Delete";
      button.style.width = "auto";
      button.style.background = "#ef7777";
      button.style.padding = "8px";
      button.addEventListener("click", () => {
        trades = trades.filter(t => t.id !== trade.id);
        if (saveTrades()) render();
      });

      action.appendChild(button);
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

    if (![entry, exit, qty, fees].every(Number.isFinite) ||
        entry <= 0 || exit <= 0 || qty <= 0 || fees < 0) {
      $("jMessage").textContent = "Please enter valid positive prices and quantity, and non-negative fees.";
      return;
    }

    const direction = side === "Long" ? 1 : -1;
    const gross = (exit - entry) * qty * direction;
    const pnl = gross - fees;

    const trade = {
      id: Date.now().toString() + Math.random().toString(16).slice(2),
      date: new Date().toISOString(),
      market,
      side,
      entry,
      exit,
      qty,
      fees,
      pnl
    };

    trades.unshift(trade);

    if (!saveTrades()) {
      trades.shift();
      return;
    }

    $("jMessage").textContent =
      `Trade saved. Net P&L: ${pnl.toFixed(2)} USDT`;

    $("jEntry").value = "";
    $("jExit").value = "";
    $("jQty").value = "";
    $("jFees").value = "0";

    render();
  });

  render();
})();
