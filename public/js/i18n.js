(() => {
  const translations = {
    en: {
      navHome: "Home",
      navCalculator: "Calculator",
      navJournal: "Journal",
      navInsights: "Analysis",
      navSettings: "Settings",
      navWallet: "My Wallet",
      appName: "TradeGuard AI",
      telegramChecking: "Checking Telegram...",
      language: "Language",
      heroEyebrow: "SMART CRYPTO RISK MANAGEMENT",
      heroTitle: "Trade Smarter. Risk Less.",
      heroDescription: "Take control of your trading decisions with position sizing, risk planning and performance tracking — all in one simple workspace.",
      calculateRisk: "Calculate My Risk",
      exploreJournal: "Explore Trade Journal",
      traderTypes: "For Spot and Futures traders · No exchange connection required",
      features: "TradeGuard features",
      calculatorFeature: "01 · Position Calculator",
      calculatorDescription: "Estimate position size, risk amount and required margin before entering a trade.",
      journalFeature: "02 · Trading Journal",
      journalDescription: "Record trades and review your results, wins, losses and cumulative performance.",
      insightsFeature: "03 · Performance Insights",
      insightsDescription: "Understand your trading patterns with statistics, charts and rule-based feedback.",
      processTitle: "Build a more disciplined trading process",
      processDescription: "Plan your risk. Record your decisions. Learn from your results.",
      calculatorTitle: "Position Risk Calculator",
      balance: "Account balance (USDT)",
      risk: "Risk per trade (%)",
      entry: "Entry price",
      stop: "Stop-loss price",
      marketType: "Market type",
      spot: "Spot",
      futures: "Futures",
      leverage: "Leverage (Futures)",
      calculatePosition: "Calculate Position",
      riskOverview: "Risk Overview",
      riskBudget: "Your risk budget",
      maximumLoss: "Maximum planned loss based on your inputs.",
      coach: "TradeGuard Coach",
      coachDescription: "A disciplined trade starts with a defined entry, stop-loss and risk limit.",
      riskWarning: "Never risk money you cannot afford to lose.",
      journalTitle: "Trade Journal",
      journalDescription: "Record and review your trading performance.",
      market: "Market",
      direction: "Direction",
      long: "Long",
      short: "Short",
      exit: "Exit price",
      quantity: "Quantity",
      fees: "Total fees (USDT)",
      saveTrade: "Save Trade",
      history: "Trade History",
      period: "Performance period",
      allTrades: "All trades",
      today: "Today",
      last7: "Last 7 days",
      last30: "Last 30 days",
      chart: "Performance Chart",
      pricingTitle: "Simple Plans for Every Trader",
      pricingDescription: "Start with the essential tools. Upgrade when you need more.",
      available: "AVAILABLE NOW",
      comingSoon: "COMING SOON",
      free: "Free",
      forever: "/ forever",
      riskCalculator: "Position Risk Calculator",
      spotFutures: "Spot and Futures support",
      cloudJournal: "Cloud Trade Journal",
      performanceStats: "Trading Performance Statistics",
      basicCoach: "Basic TradeGuard Coach",
      disciplinedHabits: "Everything you need to build disciplined trading habits.",
      advancedAnalytics: "Advanced Performance Analytics",
      historyExport: "Trade History Export",
      riskInsights: "Advanced Risk Insights",
      proTools: "More Professional Tools",
      comingSoonPlan: "Coming Soon"
,
      pro: "Pro",

      syncOld: "Old trades transferred. Account trades are loaded.",
      syncLoaded: "Your account trades are loaded.",
      syncFailed: "Sync incomplete. Your browser trades are preserved. Please retry.",
      localNoId: "A local trade has no ID",
      transferFailed: "A local trade could not be transferred",
      loadFailed: "Could not load account trades",
      invalidList: "Invalid trade list response",
      localSaveFailed: "Could not save data in this browser.",
      chartEmpty: "Record trades to see your performance chart.",
      breakEven: "BREAK-EVEN",
      trade: "Trade",
      winningTrade: "Winning trade",
      losingTrade: "Losing trade",
      cumulativePnl: "Cumulative Net P&L",
      totalTrades: "Total trades",
      netPnl: "Net P&L",
      winRate: "Win rate",
      averageWin: "Average win",
      averageLoss: "Average loss",
      profitFactor: "Profit factor",
      losingStreak: "Current losing streak",
      coachAnalysis: "Rule-based analysis of your recorded trades. This is not a generative AI assessment.",
      coachEmpty: "Record trades to receive performance insights.",
      coachNegative: "Your recorded net P&L is negative. Review your risk limits.",
      coachWinRate: "Your win rate is below 40%. Review your entry strategy.",
      coachStreak: "You have at least three consecutive losses. Consider pausing and reviewing your plan.",
      coachAvgLoss: "Your average loss is larger than your average win.",
      coachGood: "No major rule-based warning detected. Continue following your trading plan.",
      noTrades: "No trades recorded yet.",
      date: "Date",
      side: "Side",
      action: "Action",
      delete: "Delete",
      deleteFailed: "Delete failed",
      deleteError: "Could not delete trade.",
      invalidTrade: "Enter valid prices, quantity and fees.",
      saveFailed: "Trade save failed",
      accountSaveFailed: "Could not save trade to your account.",
      saved: "Trade saved. Net P&L: ",
      cumulative: "Cumulative"
,

      telegramConnectedLifetime: "Connected to Telegram ✓ | Lifetime Premium",
      telegramConnectedPro: "Connected to Telegram ✓ | Pro Plan",
      telegramConnectedFree: "Connected to Telegram ✓ | Free Plan",
      telegramConnected: "Connected to Telegram ✓",
      telegramOpenInside: "Open inside Telegram",
      telegramWaiting: "Waiting for Telegram login",
      telegramConnecting: "Connecting to Telegram...",
      telegramLoginFailed: "Telegram login failed"
,

      calcInvalid: "Please enter valid positive values. Risk must be at most 100%.",
      calcMaxLoss: "Maximum planned loss",
      calcQuantity: "Position quantity",
      calcValue: "Position value",
      calcMargin: "Estimated margin",
      calcDistance: "Stop distance",
      calcDisclaimer: "Estimate only. Fees, slippage, funding, contract rules and liquidation risk are not included. Actual loss may differ.",
      pricingNote: "Planned features. Pricing and availability will be announced later. No payment is being collected now."
,
      footer: "TradeGuard AI · Risk first. Trade smarter."
    },
    fa: {
      navHome: "خانه",
      navCalculator: "محاسبه‌گر",
      navJournal: "ژورنال",
      navInsights: "تحلیل",
      navSettings: "تنظیمات",
      navWallet: "کیف پول من",
      appName: "TradeGuard AI",
      telegramChecking: "در حال بررسی تلگرام...",
      language: "زبان",
      heroEyebrow: "مدیریت هوشمند ریسک معاملات ارز دیجیتال",
      heroTitle: "هوشمندانه‌تر معامله کن؛ ریسک را کاهش بده.",
      heroDescription: "با محاسبه حجم معامله، برنامه‌ریزی ریسک و بررسی عملکرد، تصمیم‌های معاملاتی خود را بهتر مدیریت کن.",
      calculateRisk: "محاسبه ریسک",
      exploreJournal: "مشاهده ژورنال معاملات",
      traderTypes: "مناسب معاملات اسپات و فیوچرز · بدون نیاز به اتصال صرافی",
      features: "امکانات TradeGuard",
      calculatorFeature: "۰۱ · محاسبه‌گر حجم معامله",
      calculatorDescription: "پیش از ورود به معامله، حجم موقعیت، میزان ریسک و مارجین موردنیاز را محاسبه کن.",
      journalFeature: "۰۲ · ژورنال معاملات",
      journalDescription: "معاملات، سود و زیان و عملکرد تجمعی خود را ثبت و بررسی کن.",
      insightsFeature: "۰۳ · تحلیل عملکرد",
      insightsDescription: "با آمار، نمودارها و بازخوردهای مبتنی بر قوانین، الگوی معاملاتت را بشناس.",
      processTitle: "فرآیند معاملاتی منظم‌تری بساز",
      processDescription: "ریسک را برنامه‌ریزی کن؛ تصمیم‌ها را ثبت کن؛ از نتایج یاد بگیر.",
      calculatorTitle: "محاسبه‌گر ریسک معامله",
      balance: "موجودی حساب (USDT)",
      risk: "ریسک هر معامله (درصد)",
      entry: "قیمت ورود",
      stop: "قیمت حد ضرر",
      marketType: "نوع بازار",
      spot: "اسپات",
      futures: "فیوچرز",
      leverage: "اهرم (فیوچرز)",
      calculatePosition: "محاسبه حجم معامله",
      riskOverview: "نمای کلی ریسک",
      riskBudget: "بودجه ریسک شما",
      maximumLoss: "حداکثر زیان برنامه‌ریزی‌شده بر اساس اطلاعات واردشده.",
      coach: "دستیار TradeGuard",
      coachDescription: "معامله منظم با نقطه ورود، حد ضرر و سقف ریسک مشخص آغاز می‌شود.",
      riskWarning: "هرگز پولی را که توان از دست دادنش را نداری، در معرض ریسک قرار نده.",
      journalTitle: "ژورنال معاملات",
      journalDescription: "عملکرد معاملاتی خود را ثبت و بررسی کن.",
      market: "بازار",
      direction: "جهت معامله",
      long: "لانگ",
      short: "شورت",
      exit: "قیمت خروج",
      quantity: "حجم معامله",
      fees: "مجموع کارمزد (USDT)",
      saveTrade: "ذخیره معامله",
      history: "تاریخچه معاملات",
      period: "بازه بررسی عملکرد",
      allTrades: "تمام معاملات",
      today: "امروز",
      last7: "۷ روز گذشته",
      last30: "۳۰ روز گذشته",
      chart: "نمودار عملکرد",
      pricingTitle: "پلن‌های ساده برای معامله‌گران",
      pricingDescription: "با ابزارهای اصلی شروع کن و هر زمان نیاز داشتی ارتقا بده.",
      available: "فعال",
      comingSoon: "به‌زودی",
      free: "رایگان",
      forever: "/ همیشگی",
      riskCalculator: "محاسبه‌گر ریسک معامله",
      spotFutures: "پشتیبانی از اسپات و فیوچرز",
      cloudJournal: "ژورنال معاملاتی ابری",
      performanceStats: "آمار عملکرد معاملات",
      basicCoach: "مربی پایه TradeGuard",
      disciplinedHabits: "تمام ابزارهای موردنیاز برای ایجاد عادت‌های معاملاتی منظم.",
      advancedAnalytics: "تحلیل پیشرفته عملکرد",
      historyExport: "خروجی گرفتن از تاریخچه معاملات",
      riskInsights: "بینش‌های پیشرفته مدیریت ریسک",
      proTools: "ابزارهای حرفه‌ای بیشتر",
      comingSoonPlan: "به‌زودی"
,
      pro: "حرفه‌ای",

      syncOld: "معاملات قبلی منتقل شدند و معاملات حساب بارگذاری شدند.",
      syncLoaded: "معاملات حساب شما بارگذاری شدند.",
      syncFailed: "همگام‌سازی کامل نشد. معاملات ذخیره‌شده در مرورگر حفظ شده‌اند؛ دوباره تلاش کن.",
      localNoId: "یکی از معاملات محلی شناسه ندارد.",
      transferFailed: "انتقال یکی از معاملات محلی انجام نشد.",
      loadFailed: "بارگذاری معاملات حساب ناموفق بود.",
      invalidList: "پاسخ فهرست معاملات معتبر نیست.",
      localSaveFailed: "ذخیره اطلاعات در این مرورگر ممکن نشد.",
      chartEmpty: "برای مشاهده نمودار عملکرد، معاملات خود را ثبت کن.",
      breakEven: "نقطه سربه‌سر",
      trade: "معامله",
      winningTrade: "معامله سودده",
      losingTrade: "معامله زیان‌ده",
      cumulativePnl: "سود و زیان خالص تجمعی",
      totalTrades: "تعداد معاملات",
      netPnl: "سود و زیان خالص",
      winRate: "درصد معاملات موفق",
      averageWin: "میانگین سود",
      averageLoss: "میانگین زیان",
      profitFactor: "ضریب سودآوری",
      losingStreak: "توالی زیان فعلی",
      coachAnalysis: "تحلیل معاملات ثبت‌شده بر اساس قوانین از پیش تعریف‌شده؛ این ارزیابی هوش مصنوعی مولد نیست.",
      coachEmpty: "برای دریافت تحلیل عملکرد، معاملات خود را ثبت کن.",
      coachNegative: "سود و زیان خالص ثبت‌شده منفی است. محدودیت‌های ریسک خود را بررسی کن.",
      coachWinRate: "درصد معاملات موفق کمتر از ۴۰٪ است. راهبرد ورود خود را بررسی کن.",
      coachStreak: "حداقل سه معامله زیان‌ده پیاپی داشته‌ای. توقف موقت و بازبینی برنامه را در نظر بگیر.",
      coachAvgLoss: "میانگین زیان تو از میانگین سود بیشتر است.",
      coachGood: "هشدار مهمی بر اساس قوانین شناسایی نشد. به برنامه معاملاتی خود پایبند بمان.",
      noTrades: "هنوز معامله‌ای ثبت نشده است.",
      date: "تاریخ",
      side: "جهت",
      action: "عملیات",
      delete: "حذف",
      deleteFailed: "حذف معامله ناموفق بود.",
      deleteError: "حذف معامله ممکن نشد.",
      invalidTrade: "قیمت‌ها، حجم معامله و کارمزد را به‌درستی وارد کن.",
      saveFailed: "ذخیره معامله ناموفق بود.",
      accountSaveFailed: "ذخیره معامله در حساب کاربری ممکن نشد.",
      saved: "معامله ذخیره شد. سود و زیان خالص: ",
      cumulative: "تجمعی"
,

      telegramConnectedLifetime: "اتصال به تلگرام برقرار است ✓ | اشتراک دائمی",
      telegramConnectedPro: "اتصال به تلگرام برقرار است ✓ | اشتراک حرفه‌ای",
      telegramConnectedFree: "اتصال به تلگرام برقرار است ✓ | پلن رایگان",
      telegramConnected: "اتصال به تلگرام برقرار است ✓",
      telegramOpenInside: "برنامه را داخل تلگرام باز کن",
      telegramWaiting: "در انتظار ورود از طریق تلگرام",
      telegramConnecting: "در حال اتصال به تلگرام...",
      telegramLoginFailed: "ورود از طریق تلگرام ناموفق بود"
,

      calcInvalid: "لطفاً مقادیر مثبت و معتبر وارد کن. درصد ریسک نباید بیشتر از ۱۰۰ باشد.",
      calcMaxLoss: "حداکثر زیان برنامه‌ریزی‌شده",
      calcQuantity: "حجم موقعیت",
      calcValue: "ارزش موقعیت",
      calcMargin: "مارجین تخمینی",
      calcDistance: "فاصله تا حد ضرر",
      calcDisclaimer: "این اعداد تخمینی هستند. کارمزد، لغزش قیمت، فاندینگ، قوانین قرارداد و ریسک لیکویید شدن محاسبه نشده‌اند؛ زیان واقعی ممکن است متفاوت باشد.",
      pricingNote: "این قابلیت‌ها در برنامه توسعه هستند. قیمت و زمان ارائه بعداً اعلام می‌شود. در حال حاضر هیچ پرداختی دریافت نمی‌شود."
,
      footer: "TradeGuard AI · اولویت با مدیریت ریسک"
    }
  };

  const storageKey = "tradeguard_language";

  function applyLanguage(language) {
    const lang = translations[language] ? language : "en";
    const dictionary = translations[lang];

    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";

    document.querySelectorAll("[data-i18n]").forEach(element => {
      const key = element.dataset.i18n;
      if (dictionary[key] !== undefined) {
        element.textContent = dictionary[key];
      }
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
      const key = element.dataset.i18nPlaceholder;
      if (dictionary[key] !== undefined) {
        element.placeholder = dictionary[key];
      }
    });

    const selector = document.getElementById("languageSelect");
    if (selector) selector.value = lang;

    document.title = dictionary.appName;
    localStorage.setItem(storageKey, lang);

    window.dispatchEvent(new CustomEvent("tradeguard:languagechange", {
      detail: { language: lang }
    }));
  }

  window.tradeguardLanguage = {
    t(key) {
      const lang = document.documentElement.lang || "en";
      return translations[lang]?.[key] ?? translations.en[key] ?? key;
    },
    get() {
      return document.documentElement.lang || "en";
    },
    set: applyLanguage
  };

  const savedLanguage = localStorage.getItem(storageKey) || "en";
  applyLanguage(savedLanguage);

  document.addEventListener("DOMContentLoaded", () => {
    const selector = document.getElementById("languageSelect");
    if (selector) {
      selector.addEventListener("change", () => {
        applyLanguage(selector.value);
      });
    }
  });
})();
