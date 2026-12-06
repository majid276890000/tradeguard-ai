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
  let serverMode = false;
  let syncing = false;

  async function loadServerTrades() {
    if (syncing || serverMode) return;

    const token = sessionStorage.getItem("tradeguard_token");
    if (!token) return;

    syncing = true;
    const saveButton = $("jSave");
    if (saveButton) saveButton.disabled = true;

    try {
      const localTrades = loadTrades();

      // Transfer old browser trades using their original IDs.
      for (const trade of localTrades) {
        if (!trade.id) {
          throw new Error("A local trade has no ID");
        }

        const response = await fetch("/api/trades", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            ...trade,
            clientTradeId: String(trade.id)
          })
        });

        if (!response.ok) {
          throw new Error("A local trade could not be transferred");
        }
      }

      const response = await fetch("/api/trades", {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error("Could not load account trades");
      }

      const data = await response.json();

      if (!Array.isArray(data.trades)) {
        throw new Error("Invalid trade list response");
      }

      // Clear local data only after transfer and server loading succeed.
      localStorage.removeItem(KEY);

      trades = data.trades;
      serverMode = true;
      $("jMessage").textContent = localTrades.length
        ? "Old trades transferred. Account trades are loaded."
        : "Your account trades are loaded.";

      render();
    } catch (error) {
      console.error("Trade synchronization failed:", error);
      $("jMessage").textContent =
        "Sync incomplete. Your browser trades are preserved. Please retry.";
    } finally {
      syncing = false;
      if (saveButton) saveButton.disabled = false;
    }
  }

  window.addEventListener("tradeguard:authenticated", loadServerTrades);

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

  function getFilteredTrades() {
    const period = $("jPeriod").value;
    if (period === "all") return trades;

    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (period === "7") start.setDate(start.getDate() - 6);
    if (period === "30") start.setDate(start.getDate() - 29);

    return trades.filter(trade => {
      const date = new Date(trade.date);
      return Number.isFinite(date.getTime()) &&
        date >= start && date <= now;
    });
  }

  function renderChart(items) {
    const container = $("jChart");
    container.replaceChildren();

    if (!items.length) {
      addText(container, "p", "Record trades to see your performance chart.");
      return;
    }

    const chronological = [...items].reverse();
    let running = 0;
    const points = chronological.map((trade, i) => {
      running += trade.pnl;
      return { trade, index: i + 1, pnl: trade.pnl, cumulative: running };
    });

    const values = points.map(p => p.cumulative);
    const width = 700, height = 300;
    const left = 55, right = 25, top = 35, bottom = 45;
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const range = max - min || 1;

    const x = i => left + (points.length === 1
      ? (width-left-right)/2
      : i * (width-left-right)/(points.length-1));
    const y = value => top + (max-value)*(height-top-bottom)/range;

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Cumulative trading performance by trade");

    function addSvg(tag, attrs, content) {
      const el = document.createElementNS(ns, tag);
      Object.entries(attrs).forEach(([key, value]) =>
        el.setAttribute(key, value));
      if (content !== undefined) el.textContent = content;
      svg.appendChild(el);
      return el;
    }

    addSvg("line", {
      x1: left, x2: width-right,
      y1: y(0), y2: y(0),
      stroke: "#f5c76b", "stroke-width": 2,
      "stroke-dasharray": "7 5"
    });

    addSvg("text", {
      x: width-right, y: Math.max(14, y(0)-9),
      fill: "#f5c76b", "font-size": 12,
      "text-anchor": "end", "font-weight": "bold"
    }, "BREAK-EVEN · 0.00 USDT");

    addSvg("text", {
      x: 5, y: 17, fill: "#9ba8c4", "font-size": 12
    }, "USDT");

    const line = addSvg("polyline", {
      points: points.map((p,i) => `${x(i)},${y(p.cumulative)}`).join(" "),
      fill: "none", stroke: "#64e5bd", "stroke-width": 3,
      "stroke-linecap": "round", "stroke-linejoin": "round"
    });

    points.forEach((point, i) => {
      const color = point.pnl > 0 ? "#64e5bd" :
                    point.pnl < 0 ? "#ef7777" : "#9ba8c4";

      addSvg("circle", {
        cx: x(i), cy: y(point.cumulative), r: 7,
        fill: color, stroke: "#151d32", "stroke-width": 2
      });

      addSvg("text", {
        x: x(i), y: y(point.cumulative) - 13,
        fill: color, "font-size": 12,
        "text-anchor": "middle", "font-weight": "bold"
      }, `#${point.index}`);

      addSvg("text", {
        x: x(i), y: height - 12,
        fill: "#9ba8c4", "font-size": 11,
        "text-anchor": "middle"
      }, `Trade ${point.index}`);
    });

    container.appendChild(svg);

    const legend = document.createElement("div");
    legend.style.cssText =
      "display:flex;gap:16px;flex-wrap:wrap;margin:8px 0;color:#9ba8c4;font-size:13px";

    [
      ["#64e5bd", "Winning trade"],
      ["#ef7777", "Losing trade"],
      ["#9ba8c4", "Break-even"]
    ].forEach(([color, label]) => {
      const item = document.createElement("span");
      item.textContent = "● " + label;
      item.style.color = color;
      legend.appendChild(item);
    });

    container.appendChild(legend);

    points.forEach(point => {
      const item = document.createElement("p");
      item.style.cssText = "margin:7px 0;color:#b9c5dc;font-size:13px";
      item.textContent =
        `Trade #${point.index}: ${point.pnl > 0 ? "+" : ""}${point.pnl.toFixed(2)} USDT · Cumulative: ${point.cumulative.toFixed(2)} USDT`;
      container.appendChild(item);
    });

    const summary = addText(container, "p",
      `Cumulative Net P&L: ${running.toFixed(2)} USDT · ${points.length} trades`);
    summary.className = "muted";
  }

  function render() {
    const filteredTrades = getFilteredTrades();
    const history = $("jHistory");
    history.replaceChildren();

    const total = filteredTrades.reduce((s,t) => s+t.pnl, 0);
    const wins = filteredTrades.filter(t => t.pnl > 0);
    const losses = filteredTrades.filter(t => t.pnl < 0);
    const grossWins = wins.reduce((s,t) => s+t.pnl, 0);
    const grossLosses = Math.abs(losses.reduce((s,t) => s+t.pnl, 0));
    const winRate = filteredTrades.length ? wins.length / filteredTrades.length * 100 : 0;
    const avgWin = wins.length ? grossWins / wins.length : 0;
    const avgLoss = losses.length ? grossLosses / losses.length : 0;
    const factor = grossLosses ? grossWins / grossLosses : null;

    let losingStreak = 0;
    for (const trade of filteredTrades) {
      if (trade.pnl < 0) losingStreak++;
      else break;
    }

    $("jStats").replaceChildren();

    const metrics = [
      ["Total trades", filteredTrades.length],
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

    renderChart(filteredTrades);

    $("jCoach").replaceChildren();
    addText($("jCoach"), "h3", "TradeGuard Coach");
    addText($("jCoach"), "p",
      "Rule-based analysis of your recorded trades. This is not a generative AI assessment.");

    const warnings = [];
    if (!filteredTrades.length) {
      warnings.push("Record trades to receive performance insights.");
    } else {
      if (total < 0) warnings.push("Your recorded net P&L is negative. Review your risk limits.");
      if (winRate < 40 && filteredTrades.length >= 5)
        warnings.push("Your win rate is below 40%. Review your entry strategy.");
      if (losingStreak >= 3)
        warnings.push("You have at least three consecutive losses. Consider pausing and reviewing your plan.");
      if (avgLoss > avgWin && wins.length && losses.length)
        warnings.push("Your average loss is larger than your average win.");
      if (!warnings.length)
        warnings.push("No major rule-based warning detected. Continue following your trading plan.");
    }

    warnings.forEach(w => addText($("jCoach"), "p", "• " + w));

    if (!filteredTrades.length) {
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

    filteredTrades.forEach(trade => {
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
      button.addEventListener("click", async () => {
        if (syncing) return;

        if (serverMode) {
          try {
            const token = sessionStorage.getItem("tradeguard_token");
            const response = await fetch(
              "/api/trades/" + encodeURIComponent(trade.id),
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` }
              }
            );

            if (!response.ok) throw new Error("Delete failed");
          } catch (error) {
            $("jMessage").textContent = "Could not delete trade.";
            return;
          }
        }

        trades = trades.filter(t => t.id !== trade.id);
        if (!serverMode) saveTrades();
        render();
      });
      row.appendChild(action);
      table.appendChild(row);
    });

    history.appendChild(table);
  }

    $("jPeriod").addEventListener("change", render);

  $("jSave").addEventListener("click", async () => {
    if (syncing) return;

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

    if (serverMode) {
      try {
        const token = sessionStorage.getItem("tradeguard_token");
        const response = await fetch("/api/trades", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(trade)
        });

        const data = await response.json();

        if (!response.ok || !data.trade) {
          throw new Error(data.error || "Trade save failed");
        }

        trades.unshift(data.trade);
      } catch (error) {
        $("jMessage").textContent = "Could not save trade to your account.";
        return;
      }
    } else {
      trades.unshift(trade);
      if (!saveTrades()) {
        trades.shift();
        return;
      }
    }

    $("jMessage").textContent = "Trade saved. Net P&L: " + pnl.toFixed(2) + " USDT";
    ["jEntry","jExit","jQty"].forEach(id => $(id).value = "");
    $("jFees").value = "0";
    render();
  });

  render();
})();
