(() => {
  const KEY = "tradeguard_journal_v1";
  const $ = id => document.getElementById(id);
  const t = key => window.tradeguardLanguage?.t(key) || key;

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
          throw new Error(t("localNoId"));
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
          throw new Error(t("transferFailed"));
        }
      }

      const response = await fetch("/api/trades", {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error(t("loadFailed"));
      }

      const data = await response.json();

      if (!Array.isArray(data.trades)) {
        throw new Error(t("invalidList"));
      }

      // Clear local data only after transfer and server loading succeed.
      localStorage.removeItem(KEY);

      trades = data.trades;
      serverMode = true;
      $("jMessage").textContent = localTrades.length
        ? t("syncOld")
        : t("syncLoaded");

      render();
    } catch (error) {
      console.error("Trade synchronization failed:", error);
      $("jMessage").textContent =
        t("syncFailed");
    } finally {
      syncing = false;
      if (saveButton) saveButton.disabled = false;
    }
  }

  window.addEventListener("tradeguard:authenticated", loadServerTrades);
  window.addEventListener("tradeguard:languagechange", render);

  function saveTrades() {
    try {
      localStorage.setItem(KEY, JSON.stringify(trades));
      return true;
    } catch {
      $("jMessage").textContent = t("localSaveFailed");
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
      addText(container, "p", t("chartEmpty"));
      return;
    }

    const chronological = [...items].reverse();
    let running = 0;

    const points = chronological.map((trade, i) => {
      running += trade.pnl;
      return {
        trade,
        index: i + 1,
        pnl: trade.pnl,
        cumulative: running
      };
    });

    const width = 700, height = 320;
    const left = 45, right = 20, top = 30, bottom = 48;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const maxAbs = Math.max(1, ...points.map(p => Math.abs(p.pnl)));
    const zeroY = top + plotHeight / 2;
    const scale = (plotHeight / 2 - 12) / maxAbs;
    const slot = plotWidth / points.length;
    const barWidth = Math.max(3, Math.min(34, slot * 0.62));
    const ns = "http://www.w3.org/2000/svg";

    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Profit and loss by trade");

    function addSvg(tag, attrs, content) {
      const el = document.createElementNS(ns, tag);
      Object.entries(attrs).forEach(([key, value]) =>
        el.setAttribute(key, value)
      );
      if (content !== undefined) el.textContent = content;
      svg.appendChild(el);
      return el;
    }

    addSvg("text", {
      x: 5, y: 17,
      fill: "#C2DDE5",
      "font-size": 12
    }, "USDT");

    addSvg("line", {
      x1: left,
      x2: width - right,
      y1: zeroY,
      y2: zeroY,
      stroke: "#C2DDE5",
      "stroke-width": 1.5,
      "stroke-dasharray": "5 4",
      opacity: 0.8
    });

    points.forEach((point, i) => {
      const centerX = left + slot * (i + 0.5);
      const barHeight = Math.abs(point.pnl) * scale;
      const color = point.pnl > 0 ? "#35FF78" :
                    point.pnl < 0 ? "#FF405B" : "#C2DDE5";
      const barY = point.pnl >= 0 ? zeroY - barHeight : zeroY;

      const rect = addSvg("rect", {
        x: centerX - barWidth / 2,
        y: barY,
        width: barWidth,
        height: Math.max(2, barHeight),
        rx: 3,
        fill: color,
        opacity: 0.9
      });

      const title = document.createElementNS(ns, "title");
      title.textContent =
        `Trade #${point.index}: ${point.pnl.toFixed(2)} USDT`;
      rect.appendChild(title);

      addSvg("text", {
        x: centerX,
        y: height - 13,
        fill: "#C2DDE5",
        "font-size": 11,
        "text-anchor": "middle"
      }, `#${point.index}`);

      if (points.length <= 12) {
        const labelY = point.pnl >= 0
          ? Math.max(top + 12, barY - 6)
          : Math.min(height - bottom + 5, barY + barHeight + 14);

        addSvg("text", {
          x: centerX,
          y: labelY,
          fill: color,
          "font-size": 10,
          "text-anchor": "middle"
        }, `${point.pnl > 0 ? "+" : ""}${point.pnl.toFixed(1)}`);
      }
    });

    container.appendChild(svg);

    const legend = document.createElement("div");
    legend.style.cssText =
      "display:flex;gap:16px;flex-wrap:wrap;margin:8px 0;color:#C2DDE5;font-size:13px";

    [
      ["#35FF78", t("winningTrade")],
      ["#FF405B", t("losingTrade")],
      ["#C2DDE5", t("breakEven")]
    ].forEach(([color, label]) => {
      const item = document.createElement("span");
      item.textContent = "● " + label;
      item.style.color = color;
      legend.appendChild(item);
    });

    container.appendChild(legend);

    points.forEach(point => {
      const item = document.createElement("p");
      item.style.cssText =
        "margin:7px 0;color:#F1FAFC;font-size:13px";
      item.textContent =
        `Trade #${point.index}: ${point.pnl > 0 ? "+" : ""}${point.pnl.toFixed(2)} USDT · Cumulative: ${point.cumulative.toFixed(2)} USDT`;
      container.appendChild(item);
    });

    const summary = addText(
      container,
      "p",
      `${t("cumulativePnl")}: ${running.toFixed(2)} USDT · ${points.length} ${t("trade")}`
    );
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
      [t("totalTrades"), filteredTrades.length],
      [t("netPnl"), total.toFixed(2) + " USDT"],
      [t("winRate"), winRate.toFixed(1) + "%"],
      [t("averageWin"), avgWin.toFixed(2) + " USDT"],
      [t("averageLoss"), avgLoss.toFixed(2) + " USDT"],
      [t("profitFactor"), factor === null ? (grossWins ? "N/A" : "0") : factor.toFixed(2)],
      [t("losingStreak"), losingStreak]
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
    addText($("jCoach"), "h3", t("coach"));
    addText($("jCoach"), "p",
      t("coachAnalysis"));

    const warnings = [];
    if (!filteredTrades.length) {
      warnings.push(t("coachEmpty"));
    } else {
      if (total < 0) warnings.push(t("coachNegative"));
      if (winRate < 40 && filteredTrades.length >= 5)
        warnings.push(t("coachWinRate"));
      if (losingStreak >= 3)
        warnings.push(t("coachStreak"));
      if (avgLoss > avgWin && wins.length && losses.length)
        warnings.push(t("coachAvgLoss"));
      if (!warnings.length)
        warnings.push(t("coachGood"));
    }

    warnings.forEach(w => addText($("jCoach"), "p", "• " + w));

    if (!filteredTrades.length) {
      addText(history, "p", t("noTrades"));
      return;
    }

    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse;min-width:650px";
    const head = document.createElement("tr");

    [t("date"),t("market"),t("side"),t("entry"),t("exit"),t("quantity"),t("netPnl"),t("action")]
      .forEach(label => {
        const th = addText(head, "th", label);
        th.style.cssText = "padding:10px;text-align:left;border-bottom:1px solid #35415e";
      });

    table.appendChild(head);

    filteredTrades.forEach(trade => {
      const row = document.createElement("tr");
      const values = [
        new Date(trade.date).toLocaleDateString(document.documentElement.lang === "fa" ? "fa-IR" : "en-US"),
        t(String(trade.market).toLowerCase()), t(String(trade.side).toLowerCase()), trade.entry, trade.exit,
        trade.qty, trade.pnl.toFixed(2) + " USDT"
      ];

      values.forEach(value => {
        const cell = addText(row, "td", String(value));
        cell.style.cssText = "padding:10px;border-bottom:1px solid #27334e";
      });

      const action = document.createElement("td");
      action.style.padding = "10px";
      const button = addText(action, "button", t("delete"));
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

            if (!response.ok) throw new Error(t("deleteFailed"));
          } catch (error) {
            $("jMessage").textContent = t("deleteError");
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
        ![entry,exit,qty,fees].every(value => Math.abs(value) < 1e18) ||
        entry <= 0 || exit <= 0 || qty <= 0 || fees < 0) {
      $("jMessage").textContent = t("invalidTrade");
      return;
    }

    const gross = (exit-entry)*qty*(side === "Long" ? 1 : -1);
    const pnl = gross-fees;

    if (!Number.isFinite(pnl) || Math.abs(pnl) >= 1e18) {
      $("jMessage").textContent = t("invalidTrade");
      return;
    }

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
          throw new Error(data.error || t("saveFailed"));
        }

        trades.unshift(data.trade);
      } catch (error) {
        $("jMessage").textContent = t("accountSaveFailed");
        return;
      }
    } else {
      trades.unshift(trade);
      if (!saveTrades()) {
        trades.shift();
        return;
      }
    }

    $("jMessage").textContent = t("saved") + pnl.toFixed(2) + " USDT";
    ["jEntry","jExit","jQty"].forEach(id => $(id).value = "");
    $("jFees").value = "0";
    render();
  });

  render();
})();
