window.BrokeBrilliantCurrency = (() => {
  const settingsKey = "broke-but-brilliant.settings.v1";
  const cacheKey = "broke-but-brilliant.exchange-rates.v1";
  const eventName = "broke-brilliant:currencychange";
  const currencyCodes = ["USD", "INR", "EUR", "GBP"];
  const cacheDuration = 18 * 60 * 60 * 1000;
  const apiUrl = "https://open.er-api.com/v6/latest/USD";
  let selectedCurrency = readSelectedCurrency();
  let rateData = readRateCache();
  let refreshPromise = null;
  let refreshError = null;

  function readSelectedCurrency() {
    const stored = window.localStorage.getItem(settingsKey);

    if (stored === null) {
      return "INR";
    }

    try {
      const settings = JSON.parse(stored);
      if (settings && currencyCodes.includes(settings.currency)) {
        return settings.currency;
      }
      throw new Error("Saved currency preference is invalid.");
    } catch (error) {
      console.error("Could not read the saved currency preference.", error);
      return "INR";
    }
  }

  function isValidRateCache(value) {
    return Boolean(
      value &&
        value.baseCode === "USD" &&
        Number.isFinite(Date.parse(value.updatedAt)) &&
        value.rates &&
        currencyCodes.every((code) => (
          Number.isFinite(value.rates[code]) && value.rates[code] > 0
        )),
    );
  }

  function readRateCache() {
    const stored = window.localStorage.getItem(cacheKey);

    if (stored === null) {
      return null;
    }

    try {
      const value = JSON.parse(stored);
      if (!isValidRateCache(value)) {
        throw new Error("Saved exchange-rate data has an invalid format.");
      }
      return value;
    } catch (error) {
      console.error("Could not read saved exchange rates.", error);
      return null;
    }
  }

  function getLocale(currency) {
    return {
      USD: "en-US",
      INR: "en-IN",
      EUR: "en-IE",
      GBP: "en-GB",
    }[currency] || "en-US";
  }

  function getSymbol(currency) {
    return new Intl.NumberFormat(getLocale(currency), {
      style: "currency",
      currency,
    }).formatToParts(0).find((part) => part.type === "currency").value;
  }

  function convert(amount, fromCurrency, toCurrency) {
    if (!Number.isFinite(amount) || !currencyCodes.includes(fromCurrency) || !currencyCodes.includes(toCurrency)) {
      throw new Error("Currency conversion requires a valid amount and supported currencies.");
    }

    if (fromCurrency === toCurrency) {
      return amount;
    }

    if (amount === 0) {
      return 0;
    }

    if (!rateData) {
      return null;
    }

    return (amount / rateData.rates[fromCurrency]) * rateData.rates[toCurrency];
  }

  function format(amount, baseCurrency) {
    const converted = convert(amount, baseCurrency, selectedCurrency);

    if (converted === null) {
      return "—";
    }

    return new Intl.NumberFormat(getLocale(selectedCurrency), {
      style: "currency",
      currency: selectedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(converted);
  }

  function updateStaticMoney() {
    document.querySelectorAll("[data-currency-code]").forEach((element) => {
      element.textContent = selectedCurrency;
    });
    document.querySelectorAll("[data-currency-symbol]").forEach((element) => {
      element.textContent = getSymbol(selectedCurrency);
    });
    document.querySelectorAll("[data-money-amount]").forEach((element) => {
      const value = Number(element.dataset.moneyAmount);
      const hasSign = element.dataset.moneySign === "true";
      const formatted = format(
        hasSign ? Math.abs(value) : value,
        element.dataset.moneyBase || "USD",
      );
      const sign = hasSign && formatted !== "—"
        ? value > 0 ? "+" : value < 0 ? "−" : ""
        : "";
      element.textContent = `${sign}${formatted}`;
    });
  }

  function updateRateStatus() {
    const status = document.querySelector("[data-currency-rate-status]");

    if (!status) {
      return;
    }

    if (!rateData) {
      status.textContent = refreshError
        ? "Exchange rates are unavailable. Check your connection and try again."
        : "Loading exchange rates…";
      return;
    }

    const updated = new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(rateData.updatedAt));
    status.textContent = refreshError
      ? `Using saved rates from ${updated}; refresh failed.`
      : `Rates last updated ${updated}.`;
  }

  function updateGlobalNotice() {
    let notice = document.querySelector("[data-global-currency-status]");

    if (!refreshError) {
      if (notice) {
        notice.remove();
      }
      return;
    }

    if (!notice) {
      notice = document.createElement("p");
      notice.className = "currency-rate-notice";
      notice.dataset.globalCurrencyStatus = "";
      notice.setAttribute("role", "status");
      document.body.append(notice);
    }

    if (rateData) {
      const updated = new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(rateData.updatedAt));
      notice.textContent = `Live rates could not be refreshed. Using saved rates from ${updated}.`;
    } else {
      notice.textContent = "Exchange rates are unavailable. Check your connection and reload to convert amounts.";
    }
  }

  function notify() {
    updateStaticMoney();
    updateRateStatus();
    updateGlobalNotice();
    document.dispatchEvent(new CustomEvent(eventName, {
      detail: {
        currency: selectedCurrency,
        ratesAvailable: Boolean(rateData),
        error: refreshError,
      },
    }));
  }

  async function refreshRates() {
    if (refreshPromise) {
      return refreshPromise;
    }

    refreshError = null;
    updateRateStatus();
    refreshPromise = (async () => {
      const response = await fetch(apiUrl, { cache: "no-store" });

      if (!response.ok) {
        throw new Error(`Exchange-rate service returned ${response.status}.`);
      }

      const payload = await response.json();
      const requiredRates = {};

      currencyCodes.forEach((code) => {
        requiredRates[code] = payload && payload.rates && payload.rates[code];
      });

      if (
        !payload ||
        payload.result !== "success" ||
        payload.base_code !== "USD" ||
        !Number.isFinite(payload.time_last_update_unix) ||
        !currencyCodes.every((code) => (
          Number.isFinite(requiredRates[code]) && requiredRates[code] > 0
        ))
      ) {
        throw new Error("Exchange-rate service returned incomplete data.");
      }

      const nextRateData = {
        baseCode: "USD",
        updatedAt: new Date(payload.time_last_update_unix * 1000).toISOString(),
        rates: requiredRates,
      };

      rateData = nextRateData;
      refreshError = null;
      try {
        window.localStorage.setItem(cacheKey, JSON.stringify(nextRateData));
      } catch (error) {
        console.error("Could not cache exchange rates.", error);
      }
      return nextRateData;
    })()
      .then((value) => {
        refreshPromise = null;
        notify();
        return value;
      })
      .catch((error) => {
        refreshPromise = null;
        refreshError = error;
        console.error("Could not retrieve live exchange rates.", error);
        notify();
        throw error;
      });

    return refreshPromise;
  }

  function selectCurrency(currency) {
    if (!currencyCodes.includes(currency)) {
      throw new Error(`Unsupported currency: ${currency}`);
    }

    selectedCurrency = currency;
    refreshError = null;
    notify();
  }

  function shouldRefresh() {
    if (!rateData) {
      return true;
    }

    return Date.now() - Date.parse(rateData.updatedAt) >= cacheDuration;
  }

  window.addEventListener("storage", (event) => {
    if (event.key === settingsKey || event.key === null) {
      selectedCurrency = readSelectedCurrency();
    }
    if (event.key === cacheKey || event.key === null) {
      rateData = readRateCache();
    }
    if (event.key === settingsKey || event.key === cacheKey || event.key === null) {
      notify();
      if (shouldRefresh()) {
        refreshRates().catch(() => {});
      }
    }
  });

  notify();
  if (shouldRefresh()) {
    refreshRates().catch(() => {});
  }

  return {
    convert,
    format,
    getCurrency: () => selectedCurrency,
    getSymbol,
    refreshRates,
    selectCurrency,
    eventName,
  };
})();

const themeButtons = document.querySelectorAll("[data-theme-toggle]");

themeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const isLight = document.body.classList.toggle("light-theme");
    button.setAttribute("aria-pressed", String(isLight));
  });
});

const exportButton = document.querySelector("[data-export]");

if (exportButton) {
  exportButton.addEventListener("click", () => {
    try {
      const categories = {
        food: "Food & Drink",
        income: "Income",
        books: "Books",
        groceries: "Groceries",
        shopping: "Shopping",
        other: "Other",
      };
      const stored = window.localStorage.getItem("broke-but-brilliant.transactions.v1");
      const transactions = stored === null ? [] : JSON.parse(stored);
      const isValidTransaction = (transaction) => Boolean(
        transaction &&
          typeof transaction.id === "string" &&
          typeof transaction.description === "string" &&
          transaction.description.trim() &&
          Object.prototype.hasOwnProperty.call(categories, transaction.category) &&
          Number.isFinite(transaction.amount) &&
          transaction.amount !== 0 &&
          typeof transaction.date === "string" &&
          Number.isFinite(Date.parse(`${transaction.date}T12:00:00`)) &&
          (transaction.enteredAmount === undefined || Number.isFinite(transaction.enteredAmount)) &&
          (transaction.enteredCurrency === undefined || ["USD", "INR", "EUR", "GBP"].includes(transaction.enteredCurrency)),
      );

      if (!Array.isArray(transactions) || !transactions.every(isValidTransaction)) {
        throw new Error("Stored transaction data has an invalid format.");
      }

      const printWindow = window.open("", "_blank");

      if (!printWindow) {
        window.alert("Allow pop-ups for this site to export transactions as a PDF.");
        return;
      }

      const reportDocument = printWindow.document;
      reportDocument.open();
      reportDocument.write(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Transactions — Broke But Brilliant</title></head><body></body></html>",
      );
      reportDocument.close();

      const style = reportDocument.createElement("style");
      style.textContent = `
        @page { margin: 18mm; }
        * { box-sizing: border-box; }
        body { color: #23332d; font: 14px/1.5 Arial, sans-serif; margin: 0 auto; max-width: 1000px; padding: 32px; }
        h1 { font-size: 28px; margin: 0; }
        .report-subtitle { color: #64736d; margin: 4px 0 24px; }
        .report-meta { color: #53635c; margin: 0 0 16px; }
        table { border-collapse: collapse; width: 100%; }
        thead { display: table-header-group; }
        tbody tr { break-inside: avoid; }
        th, td { border-bottom: 1px solid #dce3df; padding: 10px 8px; text-align: left; vertical-align: top; }
        th { background: #f1f5f2; color: #40534a; font-size: 12px; text-transform: uppercase; }
        .amount { text-align: right; white-space: nowrap; }
        .empty { background: #f7f9f8; border-radius: 8px; color: #53635c; padding: 18px; }
        .print-actions { margin-top: 24px; }
        button { background: #2c443e; border: 0; border-radius: 6px; color: white; cursor: pointer; font: inherit; padding: 10px 16px; }
        @media print { body { max-width: none; padding: 0; } .print-actions { display: none; } }
      `;
      reportDocument.head.append(style);

      const heading = reportDocument.createElement("h1");
      heading.textContent = "Transactions";
      const subtitle = reportDocument.createElement("p");
      subtitle.className = "report-subtitle";
      subtitle.textContent = "Broke But Brilliant";
      const meta = reportDocument.createElement("p");
      meta.className = "report-meta";
      meta.textContent = `${transactions.length} transaction${transactions.length === 1 ? "" : "s"} · Generated ${new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date())}`;
      reportDocument.body.append(heading, subtitle, meta);

      if (transactions.length === 0) {
        const emptyMessage = reportDocument.createElement("p");
        emptyMessage.className = "empty";
        emptyMessage.textContent = "No transactions have been recorded yet.";
        reportDocument.body.append(emptyMessage);
      } else {
        const table = reportDocument.createElement("table");
        const tableHead = reportDocument.createElement("thead");
        const headerRow = reportDocument.createElement("tr");
        ["Date", "Description", "Category", "Amount"].forEach((label) => {
          const cell = reportDocument.createElement("th");
          cell.textContent = label;
          if (label === "Amount") {
            cell.className = "amount";
          }
          headerRow.append(cell);
        });
        tableHead.append(headerRow);
        const tableBody = reportDocument.createElement("tbody");
        const selectedCurrency = window.BrokeBrilliantCurrency.getCurrency();

        function formatAmount(transaction) {
          const sign = transaction.amount > 0 ? "+" : "−";

          if (
            transaction.enteredCurrency === selectedCurrency &&
            Number.isFinite(transaction.enteredAmount)
          ) {
            return `${sign}${window.BrokeBrilliantCurrency.format(
              Math.abs(transaction.enteredAmount),
              transaction.enteredCurrency,
            )}`;
          }

          const converted = window.BrokeBrilliantCurrency.format(
            Math.abs(transaction.amount),
            "USD",
          );
          if (converted !== "—") {
            return `${sign}${converted}`;
          }

          const hasEnteredAmount = Number.isFinite(transaction.enteredAmount)
            && ["USD", "INR", "EUR", "GBP"].includes(transaction.enteredCurrency);
          const sourceCurrency = hasEnteredAmount ? transaction.enteredCurrency : "USD";
          const sourceAmount = hasEnteredAmount
            ? transaction.enteredAmount
            : transaction.amount;
          const originalAmount = new Intl.NumberFormat("en", {
            style: "currency",
            currency: sourceCurrency,
          }).format(Math.abs(sourceAmount));
          return `${sign}${originalAmount}`;
        }

        transactions
          .slice()
          .sort((first, second) => second.date.localeCompare(first.date))
          .forEach((transaction) => {
            const row = reportDocument.createElement("tr");
            const date = reportDocument.createElement("td");
            const description = reportDocument.createElement("td");
            const category = reportDocument.createElement("td");
            const amount = reportDocument.createElement("td");
            const transactionDate = new Date(`${transaction.date}T12:00:00`);

            date.textContent = new Intl.DateTimeFormat("en", {
              year: "numeric",
              month: "short",
              day: "numeric",
            }).format(transactionDate);
            description.textContent = transaction.description;
            category.textContent = categories[transaction.category];
            amount.className = "amount";
            amount.textContent = formatAmount(transaction);
            row.append(date, description, category, amount);
            tableBody.append(row);
          });

        table.append(tableHead, tableBody);
        reportDocument.body.append(table);
      }

      const actions = reportDocument.createElement("div");
      actions.className = "print-actions";
      const printButton = reportDocument.createElement("button");
      printButton.type = "button";
      printButton.textContent = "Print / Save as PDF";
      printButton.addEventListener("click", () => {
        printWindow.focus();
        printWindow.print();
      });
      actions.append(printButton);
      reportDocument.body.append(actions);

      printWindow.setTimeout(() => {
        printWindow.focus();
        printWindow.print();
      }, 250);
    } catch (error) {
      console.error("Could not export transactions.", error);
      window.alert("Your transactions could not be exported. Check your saved data and try again.");
    }
  });
}

(() => {
  const storageKey = "broke-but-brilliant.finance.v1";
  const refillApp = document.querySelector("[data-refill-app]");
  const transactionsApp = document.querySelector("[data-transactions-app]");

  function makeEmptyState() {
    return { allowance: 0, periodId: "", transactions: [] };
  }

  function isValidState(state) {
    return Boolean(
      state &&
        typeof state === "object" &&
        Number.isFinite(state.allowance) &&
        state.allowance >= 0 &&
        typeof state.periodId === "string" &&
        Array.isArray(state.transactions) &&
        state.transactions.every(
          (transaction) =>
            transaction &&
            typeof transaction.id === "string" &&
            typeof transaction.description === "string" &&
            Number.isFinite(transaction.amount) &&
            transaction.amount > 0 &&
            typeof transaction.createdAt === "string" &&
            Number.isFinite(Date.parse(transaction.createdAt)) &&
            typeof transaction.periodId === "string",
        ),
    );
  }

  function readState() {
    const stored = window.localStorage.getItem(storageKey);

    if (stored === null) {
      return makeEmptyState();
    }

    const state = JSON.parse(stored);

    if (!isValidState(state)) {
      throw new Error("Stored allowance data has an invalid format.");
    }

    return state;
  }

  function showStatus(element, message, isError) {
    if (!element) {
      if (isError) {
        console.error(message);
      }
      return;
    }

    element.textContent = message;
    element.dataset.error = String(isError);
  }

  function loadState(statusElement) {
    try {
      return readState();
    } catch (error) {
      showStatus(
        statusElement,
        "Your allowance data could not be loaded. Check browser storage and try again.",
        true,
      );
      console.error("Could not load allowance data.", error);
      return null;
    }
  }

  function saveState(state, statusElement) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
      showStatus(statusElement, "", false);
      return true;
    } catch (error) {
      showStatus(
        statusElement,
        "Your changes could not be saved in this browser.",
        true,
      );
      console.error("Could not save allowance data.", error);
      return false;
    }
  }

  function moneyToCents(value) {
    return Math.round(value * 100);
  }

  function currentTransactions(state) {
    return state.transactions.filter(
      (transaction) => transaction.periodId === state.periodId,
    );
  }

  function spentAmount(state) {
    const cents = currentTransactions(state).reduce(
      (total, transaction) => total + moneyToCents(transaction.amount),
      0,
    );
    return cents / 100;
  }

  function remainingAmount(state) {
    return Math.max(
      0,
      (moneyToCents(state.allowance) - moneyToCents(spentAmount(state))) / 100,
    );
  }

  function formatMoney(amount) {
    return window.BrokeBrilliantCurrency.format(amount, "INR");
  }

  function makeId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function setPumpScale() {
    if (!refillApp) {
      return;
    }

    const header = refillApp.querySelector(".refill-header");
    const wordmark = refillApp.querySelector(".refill-wordmark");

    if (header && wordmark) {
      const viewportWidth = window.innerWidth;
      let wordmarkScale = 1;

      if (viewportWidth <= 700) {
        wordmarkScale = Math.min(
          0.58,
          Math.max(0.24, (header.clientWidth - 8) / 925),
        );
      } else if (viewportWidth <= 1350) {
        const leftOffset = Math.min(190, Math.max(140, viewportWidth * 0.14));
        const dashboardWidth = viewportWidth <= 1100 ? 160 : 190;
        wordmarkScale = Math.min(
          0.9,
          Math.max(0.58, (header.clientWidth - leftOffset - dashboardWidth - 24) / 925),
        );
      }

      wordmark.style.setProperty("--wordmark-scale", String(wordmarkScale));
    }

    const stage = refillApp.querySelector(".pump-stage");
    const artwork = refillApp.querySelector(".pump-artwork");

    if (stage && artwork) {
      artwork.style.setProperty(
        "--pump-scale",
        String(Math.min(1.14, stage.clientWidth / 460)),
      );
    }

    const jarStage = refillApp.querySelector(".jar-stage");
    const jarArtwork = refillApp.querySelector("[data-jar-artwork]");

    if (jarStage && jarArtwork) {
      jarArtwork.style.setProperty(
        "--jar-scale",
        String(Math.min(1.14, jarStage.clientWidth / 398)),
      );
    }
  }

  function initializeRefillPage() {
    setPumpScale();
    window.addEventListener("resize", setPumpScale, { passive: true });
    const status = refillApp.querySelector("[data-finance-status]");
    let state = loadState(status);

    if (!state) {
      return;
    }

    const savedAllowanceInSelectedCurrency = window.BrokeBrilliantCurrency.convert(
      state.allowance,
      "INR",
      window.BrokeBrilliantCurrency.getCurrency(),
    );
    let enteredAmount = state.allowance > 0 && savedAllowanceInSelectedCurrency !== null
      ? String(Math.round(savedAllowanceInSelectedCurrency * 100) / 100)
      : "";
    let enteredCurrency = window.BrokeBrilliantCurrency.getCurrency();
    let enteredAmountEdited = false;
    const output = refillApp.querySelector("[data-allowance-output]");
    const jarFill = refillApp.querySelector("[data-jar-fill]");
    const jarMeter = refillApp.querySelector("[data-jar-meter]");
    const jarBalance = refillApp.querySelector("[data-jar-balance]");
    const transactionLinks = refillApp.querySelectorAll("[data-transactions-link]");
    const pumpArtwork = refillApp.querySelector(".pump-artwork");

    function renderEnteredAmount() {
      output.textContent = window.BrokeBrilliantCurrency.format(
        Number(enteredAmount || "0"),
        enteredCurrency,
      );
    }

    function renderAllowance(animate) {
      const remaining = remainingAmount(state);
      const percentage =
        state.allowance > 0 ? (remaining / state.allowance) * 100 : 0;

      jarFill.classList.toggle("is-animated", animate);
      jarFill.classList.toggle("is-filled", percentage > 0);
      jarFill.style.height = `${percentage}%`;
      jarMeter.setAttribute("aria-valuenow", String(Math.round(percentage)));
      jarMeter.setAttribute(
        "aria-valuetext",
        state.allowance > 0
          ? `${Math.round(percentage)} percent remaining, ${formatMoney(remaining)}`
          : "No allowance set",
      );
      jarMeter.classList.toggle("jar-meter-active", state.allowance > 0);
      jarBalance.hidden = state.allowance <= 0;
      jarBalance.textContent = `${formatMoney(remaining)} remaining`;
      transactionLinks.forEach((link) => {
        link.hidden = state.allowance <= 0;
      });
    }

    function appendDigit(digit) {
      if (digit === ".") {
        if (!enteredAmount.includes(".")) {
          enteredAmount = enteredAmount ? `${enteredAmount}.` : "0.";
        }
      } else {
        const [whole, fraction] = enteredAmount.split(".");

        if (fraction !== undefined) {
          if (fraction.length < 2) {
            enteredAmount += digit;
          }
        } else if (whole.length < 9) {
          enteredAmount =
            whole === "0" ? digit : `${enteredAmount}${digit}`;
        }
      }

      enteredAmountEdited = true;
      renderEnteredAmount();
      showStatus(status, "", false);
    }

    function refill() {
      const enteredValue = Math.round(Number(enteredAmount) * 100) / 100;

      if (!Number.isFinite(enteredValue) || enteredValue <= 0) {
        showStatus(status, "Enter an allowance amount before refilling.", true);
        return;
      }

      const convertedAmount = window.BrokeBrilliantCurrency.convert(
        enteredValue,
        enteredCurrency,
        "INR",
      );

      if (convertedAmount === null) {
        showStatus(status, "Exchange rates are still loading. Try refilling again shortly.", true);
        return;
      }

      const amount = Math.round(convertedAmount * 100) / 100;
      const nextState = {
        allowance: amount,
        periodId: makeId(),
        transactions: state.transactions,
      };

      if (!saveState(nextState, status)) {
        return;
      }

      state = nextState;
      enteredAmount = String(enteredValue);
      enteredAmountEdited = false;
      renderEnteredAmount();
      renderAllowance(true);
      pumpArtwork.classList.remove("is-refilling");
      window.requestAnimationFrame(() => {
        pumpArtwork.classList.add("is-refilling");
      });
      window.setTimeout(() => {
        pumpArtwork.classList.remove("is-refilling");
      }, 1400);
      showStatus(
        status,
        `Allowance set to ${window.BrokeBrilliantCurrency.format(enteredValue, enteredCurrency)}. Your jar is full.`,
        false,
      );
    }

    refillApp.querySelectorAll("[data-key]").forEach((button) => {
      button.addEventListener("click", () => appendDigit(button.dataset.key));
    });

    refillApp.querySelector("[data-backspace]").addEventListener("click", () => {
      enteredAmount = enteredAmount.slice(0, -1);
      enteredAmountEdited = true;
      renderEnteredAmount();
      showStatus(status, "", false);
    });

    refillApp.querySelector("[data-clear]").addEventListener("click", () => {
      enteredAmount = "";
      enteredAmountEdited = true;
      renderEnteredAmount();
      showStatus(status, "", false);
    });

    refillApp.querySelector("[data-refill]").addEventListener("click", refill);

    refillApp.addEventListener("keydown", (event) => {
      if (/^[0-9]$/.test(event.key) || event.key === ".") {
        event.preventDefault();
        appendDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        enteredAmount = enteredAmount.slice(0, -1);
        enteredAmountEdited = true;
        renderEnteredAmount();
      } else if (event.key === "Escape") {
        enteredAmount = "";
        enteredAmountEdited = true;
        renderEnteredAmount();
      } else if (event.key === "Enter" && event.target === refillApp) {
        event.preventDefault();
        refill();
      }
    });

    renderEnteredAmount();
    renderAllowance(false);
    window.addEventListener("storage", (event) => {
      if (event.key === storageKey) {
        const updatedState = loadState(status);

        if (updatedState) {
          state = updatedState;
          if (!enteredAmountEdited) {
            const converted = window.BrokeBrilliantCurrency.convert(
              state.allowance,
              "INR",
              enteredCurrency,
            );
            enteredAmount = converted === null
              ? ""
              : String(Math.round(converted * 100) / 100);
          }
          renderEnteredAmount();
          renderAllowance(true);
        }
      }
    });
    document.addEventListener(window.BrokeBrilliantCurrency.eventName, () => {
      const nextCurrency = window.BrokeBrilliantCurrency.getCurrency();

      if (enteredCurrency !== nextCurrency) {
        if (enteredAmountEdited) {
          const converted = window.BrokeBrilliantCurrency.convert(
            Number(enteredAmount || "0"),
            enteredCurrency,
            nextCurrency,
          );
          if (converted !== null) {
            enteredAmount = String(Math.round(converted * 100) / 100);
          }
        } else if (state.allowance > 0) {
          const converted = window.BrokeBrilliantCurrency.convert(
            state.allowance,
            "INR",
            nextCurrency,
          );
          enteredAmount = converted === null
            ? ""
            : String(Math.round(converted * 100) / 100);
        }
        enteredCurrency = nextCurrency;
      }

      renderEnteredAmount();
      renderAllowance(false);
    });
  }

  function initializeTransactionsPage() {
    const status = transactionsApp.querySelector("[data-finance-status]");
    const form = transactionsApp.querySelector("[data-transaction-form]");
    const descriptionInput = form.elements.description;
    const amountInput = form.elements.amount;
    const list = transactionsApp.querySelector("[data-transaction-list]");
    const emptyMessage = transactionsApp.querySelector("[data-transaction-empty]");
    const allowanceTotal = transactionsApp.querySelector("[data-allowance-total]");
    const spentTotal = transactionsApp.querySelector("[data-spent-total]");
    const remainingTotal = transactionsApp.querySelector("[data-remaining-total]");
    let state = loadState(status);

    if (!state) {
      return;
    }

    function renderTransactions() {
      const spent = spentAmount(state);
      const remaining = remainingAmount(state);

      allowanceTotal.textContent = formatMoney(state.allowance);
      spentTotal.textContent = formatMoney(spent);
      remainingTotal.textContent = formatMoney(remaining);
      list.replaceChildren();

      const transactions = [...state.transactions].sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      );

      transactions.forEach((transaction) => {
        const item = document.createElement("li");
        const details = document.createElement("span");
        const description = document.createElement("strong");
        const date = document.createElement("small");
        const amount = document.createElement("strong");

        item.className = "transaction-item";
        description.textContent = transaction.description;
        date.textContent = new Intl.DateTimeFormat("en-IN", {
          dateStyle: "medium",
        }).format(new Date(transaction.createdAt));
        if (transaction.periodId !== state.periodId) {
          date.textContent += " · Previous allowance";
        }
        amount.textContent = `−${formatMoney(transaction.amount)}`;
        details.append(description, date);
        item.append(details, amount);
        list.append(item);
      });

      emptyMessage.hidden = transactions.length > 0;
      form.querySelector('[type="submit"]').disabled = state.allowance <= 0;

      if (state.allowance <= 0) {
        showStatus(status, "Set your monthly allowance before adding spending.", false);
      } else if (!status.dataset.error || status.dataset.error !== "true") {
        showStatus(status, "", false);
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const description = descriptionInput.value.trim();
      const enteredAmount = Math.round(Number(amountInput.value) * 100) / 100;

      if (state.allowance <= 0) {
        showStatus(status, "Set your monthly allowance before adding spending.", true);
        return;
      }

      if (!description || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
        showStatus(status, "Enter a description and a valid amount.", true);
        return;
      }

      const convertedAmount = window.BrokeBrilliantCurrency.convert(
        enteredAmount,
        window.BrokeBrilliantCurrency.getCurrency(),
        "INR",
      );

      if (convertedAmount === null) {
        showStatus(status, "Exchange rates are still loading. Try adding the transaction again shortly.", true);
        return;
      }

      const amount = Math.round(convertedAmount * 100) / 100;

      if (amount > remainingAmount(state)) {
        showStatus(
          status,
          `That is more than the ${formatMoney(remainingAmount(state))} left in your allowance.`,
          true,
        );
        return;
      }

      const nextState = {
        ...state,
        transactions: [
          ...state.transactions,
          {
            id: makeId(),
            description,
            amount,
            createdAt: new Date().toISOString(),
            periodId: state.periodId,
          },
        ],
      };

      if (!saveState(nextState, status)) {
        return;
      }

      state = nextState;
      form.reset();
      renderTransactions();
      showStatus(status, "Transaction added. Your jar has been updated.", false);
    });

    renderTransactions();

    window.addEventListener("storage", (event) => {
      if (event.key === storageKey) {
        const updatedState = loadState(status);

        if (updatedState) {
          state = updatedState;
          renderTransactions();
        }
      }
    });
    document.addEventListener(window.BrokeBrilliantCurrency.eventName, renderTransactions);
  }

  if (refillApp) {
    initializeRefillPage();
  }

  if (transactionsApp) {
    initializeTransactionsPage();
  }

})();

(() => {
  const savingsApp = document.querySelector("[data-savings-app]");

  if (!savingsApp) {
    return;
  }

  const storageKey = "broke-but-brilliant.savings.v1";
  const list = savingsApp.querySelector("[data-saving-goals]");
  const total = savingsApp.querySelector("[data-savings-total]");
  const status = savingsApp.querySelector("[data-savings-status]");
  const header = savingsApp.querySelector(".savings-header");
  const wordmark = savingsApp.querySelector(".savings-wordmark");
  const bankArea = savingsApp.querySelector("[data-savings-bank]");
  const dialog = document.querySelector("[data-saving-goal-dialog]");
  const form = document.querySelector("[data-saving-goal-form]");
  const formStatus = document.querySelector("[data-saving-goal-form-status]");
  const goalsButton = savingsApp.querySelector("[data-add-saving-goal]");
  const saveButton = savingsApp.querySelector("[data-open-save-money]");
  const saveDialog = document.querySelector("[data-saving-money-dialog]");
  const saveForm = document.querySelector("[data-saving-money-form]");
  const saveFormStatus = document.querySelector("[data-saving-money-status]");
  const tipsList = savingsApp.querySelector("[data-personalized-saving-tips]");
  const activityKeys = new Set([
    storageKey,
    "broke-but-brilliant.settings.v1",
    "broke-but-brilliant.transactions.v1",
    "broke-but-brilliant.finance.v1",
    "broke-but-brilliant.bills.v1",
  ]);
  let goals = [];

  function defaultGoals() {
    return [];
  }

  function isValidGoal(goal) {
    return Boolean(
      goal &&
        typeof goal.id === "string" &&
        typeof goal.name === "string" &&
        goal.name.trim() &&
        Number.isFinite(goal.saved) &&
        goal.saved >= 0 &&
        Number.isFinite(goal.target) &&
        goal.target > 0,
    );
  }

  function readGoals() {
    const stored = window.localStorage.getItem(storageKey);

    if (stored === null) {
      return defaultGoals();
    }

    const parsed = JSON.parse(stored);

    if (!Array.isArray(parsed) || !parsed.every(isValidGoal)) {
      throw new Error("Stored saving goals have an invalid format.");
    }

    return parsed;
  }

  function showStatus(element, message, isError) {
    element.textContent = message;
    element.dataset.error = String(isError);
  }

  function formatAmount(amount) {
    return window.BrokeBrilliantCurrency.format(amount, "USD");
  }

  function formatTipMoney(value) {
    return formatAmount(value);
  }

  function isActivityTransaction(transaction) {
    return Boolean(
      transaction &&
        typeof transaction.description === "string" &&
        typeof transaction.category === "string" &&
        Number.isFinite(transaction.amount) &&
        typeof transaction.date === "string",
    );
  }

  function isFinanceState(value) {
    return Boolean(
      value &&
        Number.isFinite(value.allowance) &&
        typeof value.periodId === "string" &&
        Array.isArray(value.transactions) &&
        value.transactions.every((transaction) => (
          transaction &&
            typeof transaction.description === "string" &&
            Number.isFinite(transaction.amount) &&
            typeof transaction.createdAt === "string" &&
            typeof transaction.periodId === "string"
        )),
    );
  }

  function isBill(value) {
    return Boolean(
      value &&
        typeof value.name === "string" &&
        typeof value.detail === "string" &&
        Number.isFinite(value.amount) &&
        typeof value.paid === "boolean",
    );
  }

  function readActivity(key, label, isValid) {
    const stored = window.localStorage.getItem(key);

    if (stored === null) {
      return { present: false, value: null, error: false };
    }

    let value;

    try {
      value = JSON.parse(stored);
    } catch (error) {
      console.error(`Could not read ${label} for personalized saving tips.`, error);
      return { present: true, value: null, error: true };
    }

    if (!isValid(value)) {
      console.error(`Saved ${label} data has an unexpected format.`);
      return { present: true, value: null, error: true };
    }

    return { present: true, value, error: false };
  }

  function personalizedActivity() {
    const transactionData = readActivity(
      "broke-but-brilliant.transactions.v1",
      "transactions",
      (value) => Array.isArray(value) && value.every(isActivityTransaction),
    );
    const financeData = readActivity(
      "broke-but-brilliant.finance.v1",
      "allowance activity",
      isFinanceState,
    );
    const billData = readActivity(
      "broke-but-brilliant.bills.v1",
      "bills",
      (value) => Array.isArray(value) && value.every(isBill),
    );

    if (transactionData.error || financeData.error || billData.error) {
      return { error: true };
    }

    const allowance = financeData.present && financeData.value.allowance > 0
      ? window.BrokeBrilliantCurrency.convert(financeData.value.allowance, "INR", "USD")
      : 0;

    if (allowance === null) {
      return { error: true, ratePending: true };
    }

    let income = 0;
    let spending = 0;
    const categorySpending = new Map();
    const hasSavedTransactions = transactionData.present && transactionData.value.length > 0;
    const financeTransactions = financeData.present
      ? financeData.value.transactions.filter(
        (transaction) => transaction.periodId === financeData.value.periodId,
      )
      : [];

    if (hasSavedTransactions) {
      transactionData.value.forEach((transaction) => {
        if (transaction.amount > 0) {
          income += transaction.amount;
        } else if (transaction.amount < 0) {
          const expense = Math.abs(transaction.amount);
          spending += expense;
          categorySpending.set(
            transaction.category,
            (categorySpending.get(transaction.category) || 0) + expense,
          );
        }
      });
    } else if (financeData.present) {
      for (const transaction of financeTransactions) {
        const convertedSpending = window.BrokeBrilliantCurrency.convert(
          transaction.amount,
          "INR",
          "USD",
        );
        if (convertedSpending === null) {
          return { error: true, ratePending: true };
        }
        spending += convertedSpending;
      }
    }

    const topCategory = [...categorySpending.entries()]
      .sort((first, second) => second[1] - first[1])[0];
    const bills = billData.present ? billData.value.filter((bill) => !bill.paid) : [];

    return {
      error: false,
      income,
      spending,
      allowance,
      topCategory,
      bills,
    };
  }

  function createSavingTip(titleText, detailText) {
    const item = document.createElement("li");
    const bullet = document.createElement("img");
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    const detail = document.createElement("p");

    bullet.src = "assets/savings-tip-bullet.svg";
    bullet.alt = "";
    title.textContent = titleText;
    detail.textContent = detailText;
    copy.append(title, detail);
    item.append(bullet, copy);
    return item;
  }

  function renderPersonalizedTips() {
    const activity = personalizedActivity();
    tipsList.replaceChildren();

    if (activity.error) {
      tipsList.append(createSavingTip(
        activity.ratePending ? "Loading exchange rates..." : "Personalized tips are unavailable.",
        activity.ratePending
          ? "Your money-based tips will appear as soon as the current rates are ready."
          : "Check your saved transactions and bills, then reload this page.",
      ));
      return;
    }

    const tips = [];
    const availableAmount = (activity.allowance > 0 ? activity.allowance : activity.income)
      - activity.spending;

    if (availableAmount > 0) {
      const source = activity.allowance > 0 ? "allowance" : "recorded income";
      const suggestedSaving = Math.min(availableAmount, Math.max(1, Math.round(availableAmount * 0.1)));
      const goal = goals.find((item) => item.saved < item.target);
      const destination = goal ? ` toward ${goal.name}` : " toward a new savings goal";
      tips.push({
        title: `You have ${formatTipMoney(availableAmount)} left from your ${source}.`,
        detail: `Try setting aside ${formatTipMoney(suggestedSaving)}${destination}, based on your recorded activity.`,
      });
    } else if (activity.allowance > 0 || activity.income > 0) {
      const source = activity.allowance > 0 ? "allowance" : "recorded income";
      tips.push({
        title: "Your tracked spending has used your available amount.",
        detail: `Recorded expenses are ${formatTipMoney(Math.abs(availableAmount))} above your ${source}. Review flexible costs before choosing a savings amount.`,
      });
    } else if (activity.spending > 0) {
      tips.push({
        title: "Add income to complete your cash-flow picture.",
        detail: `You've recorded ${formatTipMoney(activity.spending)} in expenses, but no income or allowance. Add those details before setting a regular savings amount.`,
      });
    } else {
      tips.push({
        title: "Start with a money snapshot.",
        detail: "No transactions are saved yet. Record income and expenses to get saving tips based on your cash flow.",
      });
    }

    if (activity.bills.length > 0) {
      const billTotal = activity.bills.reduce((sum, bill) => sum + bill.amount, 0);
      tips.push({
        title: `Set aside ${formatTipMoney(billTotal)} for unpaid bills.`,
        detail: `You have ${activity.bills.length} unpaid ${activity.bills.length === 1 ? "bill" : "bills"}. Cover these before deciding how much is safe to save.`,
      });
    } else if (activity.topCategory && activity.topCategory[0] !== "other") {
      const categoryName = activity.topCategory[0].replace(/\b\w/g, (letter) => letter.toUpperCase());
      tips.push({
        title: `${categoryName} is your highest tracked spending category.`,
        detail: `You've spent ${formatTipMoney(activity.topCategory[1])} there. A small weekly limit could free up money for your goals.`,
      });
    }

    const nextGoal = goals
      .filter((goal) => goal.saved < goal.target)
      .sort((first, second) => (first.target - first.saved) - (second.target - second.saved))[0];

    if (nextGoal) {
      const remaining = nextGoal.target - nextGoal.saved;
      const progress = Math.round((nextGoal.saved / nextGoal.target) * 100);
      tips.push({
        title: `${nextGoal.name} is ${progress}% funded.`,
        detail: `${formatTipMoney(remaining)} remains. Choose a comfortable weekly amount to keep this goal moving.`,
      });
    } else if (goals.length === 0) {
      tips.push({
        title: "Give your savings a destination.",
        detail: "Add a goal and target amount so you can track progress and get suggestions tied to what you're saving for.",
      });
    } else {
      tips.push({
        title: "All your current goals are funded.",
        detail: "Consider creating a new goal or keeping extra savings as a buffer for unexpected costs.",
      });
    }

    tips.slice(0, 3).forEach((tip) => {
      tipsList.append(createSavingTip(tip.title, tip.detail));
    });
  }

  function renderGoals() {
    let savedTotal = 0;

    const reactGoals = goals.map((goal) => ({
      ...goal,
      progress: Math.min(100, Math.round((goal.saved / goal.target) * 100)),
      amountText: `${formatAmount(goal.saved)} / ${formatAmount(goal.target)}`,
    }));
    const reactPages = window.BrokeBrilliantReactPages;

    if (reactPages && typeof reactPages.renderSavingGoals === "function") {
      reactPages.renderSavingGoals(reactGoals);
    } else {
      list.replaceChildren();
      reactGoals.forEach((goal) => {
        const item = document.createElement("article");
        const heading = document.createElement("div");
        const name = document.createElement("h2");
        const percentage = document.createElement("span");
        const amount = document.createElement("p");
        const progressBar = document.createElement("div");
        const progressFill = document.createElement("span");

        item.className = "saving-goal";
        heading.className = "saving-goal-heading";
        name.textContent = goal.name;
        percentage.textContent = `${goal.progress}%`;
        amount.textContent = goal.amountText;
        progressBar.className = "saving-goal-progress";
        progressBar.setAttribute("role", "progressbar");
        progressBar.setAttribute("aria-label", `${goal.name} progress`);
        progressBar.setAttribute("aria-valuemin", "0");
        progressBar.setAttribute("aria-valuemax", "100");
        progressBar.setAttribute("aria-valuenow", String(goal.progress));
        progressBar.setAttribute("aria-valuetext", `${goal.progress}% complete`);
        progressFill.style.width = `${goal.progress}%`;

        heading.append(name, percentage);
        progressBar.append(progressFill);
        item.append(heading, amount, progressBar);
        list.append(item);
      });
    }

    goals.forEach((goal) => {
      savedTotal += goal.saved;
    });

    total.textContent = `${formatAmount(savedTotal)} tucked away`;
    showStatus(status, "", false);
    renderPersonalizedTips();
  }

  function setResponsiveLayout() {
    const viewportWidth = window.innerWidth;
    let center;
    let scale;

    if (viewportWidth >= 1424) {
      center = header.clientWidth / 2;
      scale = 1;
    } else if (viewportWidth > 700) {
      const left = 128;
      const right = header.clientWidth - 206;
      scale = Math.min(1, Math.max(0.18, (right - left) / 750));
      center = (left + right) / 2;
    } else {
      center = header.clientWidth / 2;
      scale = Math.min(1, Math.max(0.18, (header.clientWidth - 8) / 750));
    }

    wordmark.style.left = `${center}px`;
    wordmark.style.setProperty("--savings-wordmark-scale", String(scale));
    const bankScale = Math.min(1.14, bankArea.clientWidth / 600);
    bankArea.style.setProperty("--bank-scale", String(bankScale));
    const savingsLayout = bankArea.closest(".savings-layout");
    if (savingsLayout) {
      savingsLayout.style.setProperty("--bank-scale", String(bankScale));
    }
  }

  function createGoalId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function persistGoals(nextGoals, feedbackElement, failureMessage) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextGoals));
      return true;
    } catch (error) {
      showStatus(feedbackElement, failureMessage, true);
      console.error("Could not save savings goals.", error);
      return false;
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const nameInput = form.elements.namedItem("name");
    const savedInput = form.elements.namedItem("saved");
    const targetInput = form.elements.namedItem("target");
    const name = nameInput.value.trim();
    const enteredSaved = Math.round(Number(savedInput.value) * 100) / 100;
    const enteredTarget = Math.round(Number(targetInput.value) * 100) / 100;

    if (
      !name
      || !Number.isFinite(enteredSaved)
      || enteredSaved < 0
      || !Number.isFinite(enteredTarget)
      || enteredTarget <= 0
    ) {
      showStatus(formStatus, "Enter a name and valid amounts for this goal.", true);
      return;
    }

    const selectedCurrency = window.BrokeBrilliantCurrency.getCurrency();
    const saved = window.BrokeBrilliantCurrency.convert(enteredSaved, selectedCurrency, "USD");
    const target = window.BrokeBrilliantCurrency.convert(enteredTarget, selectedCurrency, "USD");

    if (saved === null || target === null) {
      showStatus(formStatus, "Exchange rates are still loading. Try saving this goal again shortly.", true);
      return;
    }

    const nextGoals = [
      ...goals,
      { id: createGoalId(), name, saved, target },
    ];

    if (!persistGoals(
      nextGoals,
      formStatus,
      "Your goal could not be saved in this browser.",
    )) {
      return;
    }

    goals = nextGoals;
    renderGoals();
    form.reset();
    dialog.close();
    showStatus(status, "Saving goal added.", false);
  }

  function renderGoalOptions(select) {
    select.replaceChildren();

    goals.forEach((goal) => {
      const option = document.createElement("option");

      option.value = goal.id;
      option.textContent = goal.name;
      select.append(option);
    });
  }

  function handleSaveMoney(event) {
    event.preventDefault();
    const goalId = saveForm.elements.namedItem("goalId").value;
    const enteredAmount = Math.round(Number(saveForm.elements.namedItem("amount").value) * 100) / 100;
    const goal = goals.find((item) => item.id === goalId);

    if (!goal || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      showStatus(saveFormStatus, "Choose a goal and enter a valid amount.", true);
      return;
    }

    const amount = window.BrokeBrilliantCurrency.convert(
      enteredAmount,
      window.BrokeBrilliantCurrency.getCurrency(),
      "USD",
    );

    if (amount === null) {
      showStatus(saveFormStatus, "Exchange rates are still loading. Try saving this amount again shortly.", true);
      return;
    }

    const saved = goal.saved + amount;

    if (!Number.isFinite(saved)) {
      showStatus(saveFormStatus, "Enter a smaller amount.", true);
      return;
    }

    const nextGoals = goals.map((item) =>
      item.id === goalId ? { ...item, saved } : item,
    );

    if (!persistGoals(
      nextGoals,
      saveFormStatus,
      "Your saved amount could not be saved in this browser.",
    )) {
      return;
    }

    goals = nextGoals;
    renderGoals();
    saveForm.reset();
    saveDialog.close();
    showStatus(
      status,
      `${window.BrokeBrilliantCurrency.format(enteredAmount, window.BrokeBrilliantCurrency.getCurrency())} added to ${goal.name}.`,
      false,
    );
  }

  function loadAndRenderGoals() {
    try {
      goals = readGoals();
      renderGoals();
    } catch (error) {
      goals = [];
      renderGoals();
      total.textContent = `${formatAmount(0)} tucked away`;
      showStatus(
        status,
        "Your saving goals could not be loaded. Check browser storage and try again.",
        true,
      );
      console.error("Could not load savings goals.", error);
    }
  }

  goalsButton.addEventListener("click", () => {
    showStatus(formStatus, "", false);
    form.reset();
    form.elements.namedItem("saved").value = "0";
    dialog.showModal();
  });

  saveButton.addEventListener("click", () => {
    if (goals.length === 0) {
      showStatus(status, "Add a saving goal before saving money.", true);
      return;
    }

    const goalSelect = saveForm.elements.namedItem("goalId");

    renderGoalOptions(goalSelect);
    saveForm.reset();
    goalSelect.value = goals[0].id;
    showStatus(saveFormStatus, "", false);
    saveDialog.showModal();
  });

  form.addEventListener("submit", handleSubmit);
  dialog.querySelectorAll("[data-close-saving-goal]").forEach((button) => {
    button.addEventListener("click", () => dialog.close());
  });

  saveForm.addEventListener("submit", handleSaveMoney);
  saveDialog.querySelectorAll("[data-close-saving-money]").forEach((button) => {
    button.addEventListener("click", () => saveDialog.close());
  });

  window.addEventListener("resize", setResponsiveLayout, { passive: true });
  window.addEventListener("storage", (event) => {
    if (event.key === null || activityKeys.has(event.key)) {
      loadAndRenderGoals();
    }
  });
  document.addEventListener(window.BrokeBrilliantCurrency.eventName, renderGoals);

  setResponsiveLayout();
  loadAndRenderGoals();
})();

(() => {
  const app = document.querySelector("[data-transaction-trail-app]");

  if (!app) {
    return;
  }

  const storageKey = "broke-but-brilliant.transactions.v1";
  const settingsKey = "broke-but-brilliant.settings.v1";
  const financeStorageKey = "broke-but-brilliant.finance.v1";
  const header = app.querySelector(".transactions-header");
  const wordmark = app.querySelector(".transactions-wordmark");
  const dashboardButton = app.querySelector(".transactions-dashboard");
  const atmStage = app.querySelector(".transactions-atm-stage");
  const rows = app.querySelector("[data-transaction-rows]");
  const emptyMessage = app.querySelector("[data-transaction-empty]");
  const period = app.querySelector("[data-transaction-period]");
  const count = app.querySelector("[data-transaction-count]");
  const net = app.querySelector("[data-transaction-net]");
  const status = app.querySelector("[data-transaction-trail-status]");
  const addButton = app.querySelector("[data-add-transaction]");
  const connectButton = app.querySelector("[data-connect-bank]");
  const addDialog = document.querySelector("[data-add-transaction-dialog]");
  const addForm = document.querySelector("[data-add-transaction-form]");
  const addStatus = document.querySelector("[data-add-transaction-status]");
  const connectDialog = document.querySelector("[data-connect-dialog]");
  let transactions = [];
  let calendarDateTimer;

  const categories = {
    food: { label: "Food & Drink", icon: "assets/transactions-category-coffee.svg" },
    income: { label: "Income", icon: "assets/transactions-category-income.svg" },
    books: { label: "Books", icon: "assets/transactions-category-books.svg" },
    groceries: { label: "Groceries", icon: "assets/transactions-category-groceries.svg" },
    shopping: { label: "Shopping", icon: "assets/transactions-icon.svg" },
    other: { label: "Other", icon: "assets/transactions-icon.svg" },
  };

  function defaultTransactions() {
    return [];
  }

  function isValidTransaction(transaction) {
    return Boolean(
      transaction &&
        typeof transaction.id === "string" &&
        typeof transaction.description === "string" &&
        transaction.description.trim() &&
        Object.prototype.hasOwnProperty.call(categories, transaction.category) &&
        Number.isFinite(transaction.amount) &&
        transaction.amount !== 0 &&
        typeof transaction.date === "string" &&
        Number.isFinite(Date.parse(`${transaction.date}T12:00:00`)) &&
        (transaction.enteredAmount === undefined || Number.isFinite(transaction.enteredAmount)) &&
        (transaction.enteredCurrency === undefined || ["USD", "INR", "EUR", "GBP"].includes(transaction.enteredCurrency)) &&
        (transaction.allowancePeriodId === undefined || typeof transaction.allowancePeriodId === "string"),
    );
  }

  function readTransactions() {
    const stored = window.localStorage.getItem(storageKey);

    if (stored === null) {
      return defaultTransactions();
    }

    const parsed = JSON.parse(stored);

    if (!Array.isArray(parsed) || !parsed.every(isValidTransaction)) {
      throw new Error("Stored transaction data has an invalid format.");
    }

    return parsed;
  }

  function showStatus(element, message, isError) {
    element.textContent = message;
    element.dataset.error = String(isError);
  }

  function formatCurrency(amount) {
    return window.BrokeBrilliantCurrency.format(amount, "USD");
  }

  function formatTransactionAmount(transaction) {
    const selectedCurrency = window.BrokeBrilliantCurrency.getCurrency();

    if (
      transaction.enteredCurrency === selectedCurrency
      && Number.isFinite(transaction.enteredAmount)
    ) {
      return window.BrokeBrilliantCurrency.format(
        Math.abs(transaction.enteredAmount),
        transaction.enteredCurrency,
      );
    }

    return formatCurrency(Math.abs(transaction.amount));
  }

  function parseLocalDate(date) {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year, month - 1, day, 12);
  }

  function formatShortDate(date) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(parseLocalDate(date));
  }

  function isValidCalendarDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year
      && date.getMonth() === month - 1
      && date.getDate() === day;
  }

  function readSelectedCalendarDate() {
    const stored = window.localStorage.getItem(settingsKey);

    if (stored === null) {
      return getLocalDateString();
    }

    let settings;
    try {
      settings = JSON.parse(stored);
    } catch (error) {
      throw new Error(`Saved calendar settings have an invalid format: ${error.message}`);
    }

    if (!settings || !isValidCalendarDate(settings.selectedDate)) {
      throw new Error("Saved calendar settings have an invalid selected date.");
    }

    const today = getLocalDateString();
    if (settings.calendarAutoDate !== today) {
      settings = {
        ...settings,
        calendarMonth: today.slice(0, 7),
        selectedDate: today,
        calendarAutoDate: today,
      };
      try {
        window.localStorage.setItem(settingsKey, JSON.stringify(settings));
      } catch (error) {
        throw new Error(`The calendar date could not be updated: ${error.message}`);
      }
    }

    return settings.selectedDate;
  }

  function renderTransactions() {
    let selectedDate;
    const reactPages = window.BrokeBrilliantReactPages;

    try {
      selectedDate = readSelectedCalendarDate();
    } catch (error) {
      period.textContent = "";
      count.textContent = "0 transactions";
      net.textContent = `Net ${formatCurrency(0)}`;
      if (reactPages && typeof reactPages.renderTransactions === "function") {
        reactPages.renderTransactions([], "The selected calendar date could not be loaded.");
      } else {
        emptyMessage.textContent = "The selected calendar date could not be loaded.";
        emptyMessage.hidden = false;
        rows.replaceChildren(emptyMessage);
      }
      showStatus(status, "The selected calendar date could not be loaded.", true);
      console.error("Could not filter transactions by calendar date.", error);
      return;
    }

    const dayTransactions = transactions
      .filter((transaction) => transaction.date === selectedDate)
      .sort(
        (first, second) =>
          second.date.localeCompare(first.date) ||
          second.id.localeCompare(first.id),
      );

    const renderedTransactions = dayTransactions.map((transaction) => {
      const category = categories[transaction.category];
      const isIncome = transaction.amount > 0;
      return {
        ...transaction,
        icon: category.icon,
        detail: `${formatShortDate(transaction.date)} · ${category.label}`,
        amountText: `${isIncome ? "+" : "-"}${formatTransactionAmount(transaction)}`,
        isIncome,
      };
    });

    if (reactPages && typeof reactPages.renderTransactions === "function") {
      reactPages.renderTransactions(renderedTransactions, "No transactions on this date.");
    } else {
      rows.replaceChildren();

      renderedTransactions.forEach((transaction) => {
        const item = document.createElement("li");
        const icon = document.createElement("span");
        const iconImage = document.createElement("img");
        const copy = document.createElement("span");
        const title = document.createElement("strong");
        const detail = document.createElement("small");
        const amount = document.createElement("strong");

        item.className = "trail-row";
        icon.className = "trail-category-icon";
        icon.dataset.category = transaction.category;
        iconImage.src = transaction.icon;
        iconImage.alt = "";
        icon.append(iconImage);
        copy.className = "trail-transaction-copy";
        title.textContent = transaction.description;
        detail.textContent = transaction.detail;
        copy.append(title, detail);
        amount.className = `trail-amount ${transaction.isIncome ? "is-income" : "is-expense"}`;
        amount.textContent = transaction.amountText;
        item.append(icon, copy, amount);
        rows.append(item);
      });

      emptyMessage.textContent = "No transactions on this date.";
      emptyMessage.hidden = dayTransactions.length > 0;
      if (dayTransactions.length === 0) {
        rows.append(emptyMessage);
      }
    }

    period.textContent = formatShortDate(selectedDate);
    count.textContent = `${dayTransactions.length} transaction${dayTransactions.length === 1 ? "" : "s"}`;
    const netAmount = dayTransactions.reduce((sum, item) => sum + item.amount, 0);
    const netSign = netAmount > 0 ? "+" : netAmount < 0 ? "-" : "";
    net.textContent = `Net ${netSign}${formatCurrency(Math.abs(netAmount))}`;
    showStatus(status, "", false);
  }

  function setResponsiveLayout() {
    const viewportWidth = window.innerWidth;
    const headerWidth = header.clientWidth;
    const wordmarkInset = parseFloat(window.getComputedStyle(wordmark).paddingLeft);
    const wordmarkWidth = wordmark.scrollWidth;
    const wordmarkContentWidth = Math.max(1, wordmarkWidth - wordmarkInset);
    const dashboardWidth = dashboardButton.offsetWidth;
    const headerGap = 24;
    let wordmarkLeft;
    let wordmarkTop = 14;
    let scale;

    if (viewportWidth >= 1240) {
      wordmarkLeft = 0;
      scale = Math.min(
        1,
        Math.max(0.18, (headerWidth - dashboardWidth - headerGap) / wordmarkWidth),
      );
    } else if (viewportWidth > 700) {
      const left = 128;
      const availableWidth = headerWidth - dashboardWidth - headerGap - left;
      scale = Math.min(1, Math.max(0.18, availableWidth / wordmarkContentWidth));
      wordmarkLeft = left - wordmarkInset * scale;
    } else {
      scale = Math.min(1, Math.max(0.18, (headerWidth - 8) / 980));
      wordmarkLeft = headerWidth / 2 - 680 * scale;
      wordmarkTop = 76;
    }

    wordmark.style.left = `${wordmarkLeft}px`;
    wordmark.style.top = `${wordmarkTop}px`;
    wordmark.style.setProperty("--transactions-wordmark-scale", String(scale));
    const atmScale = Math.min(1.14, atmStage.clientWidth / 468);
    atmStage.style.setProperty("--atm-scale", String(atmScale));
    const transactionsLayout = atmStage.closest(".transactions-layout");
    if (transactionsLayout) {
      transactionsLayout.style.setProperty("--atm-scale", String(atmScale));
    }
  }

  function persistTransactions(nextTransactions) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextTransactions));
      return true;
    } catch (error) {
      showStatus(addStatus, "Your transaction could not be saved in this browser.", true);
      console.error("Could not save transactions.", error);
      return false;
    }
  }

  function getCurrentAllowancePeriodId() {
    const stored = window.localStorage.getItem(financeStorageKey);

    if (stored === null) {
      return "";
    }

    let state;
    try {
      state = JSON.parse(stored);
    } catch (error) {
      console.error("Could not associate the transaction with the current allowance.", error);
      return "";
    }

    return state
      && Number.isFinite(state.allowance)
      && state.allowance > 0
      && typeof state.periodId === "string"
      ? state.periodId
      : "";
  }

  function createTransactionId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function scheduleCalendarDateCheck() {
    window.clearTimeout(calendarDateTimer);
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );

    calendarDateTimer = window.setTimeout(() => {
      renderTransactions();
      scheduleCalendarDateCheck();
    }, nextMidnight.getTime() - now.getTime() + 50);
  }

  function handleAddTransaction(event) {
    event.preventDefault();
    const description = addForm.elements.namedItem("description").value.trim();
    const enteredAmount = Math.round(Number(addForm.elements.namedItem("amount").value) * 100) / 100;
    const direction = addForm.elements.namedItem("direction").value;
    let category = addForm.elements.namedItem("category").value;

    if (!description || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      showStatus(addStatus, "Enter a description and a valid amount.", true);
      return;
    }

    const convertedAmount = window.BrokeBrilliantCurrency.convert(
      enteredAmount,
      window.BrokeBrilliantCurrency.getCurrency(),
      "USD",
    );

    if (convertedAmount === null) {
      showStatus(addStatus, "Exchange rates are still loading. Try adding this transaction again shortly.", true);
      return;
    }

    const amount = convertedAmount;
    const enteredCurrency = window.BrokeBrilliantCurrency.getCurrency();
    const allowancePeriodId = getCurrentAllowancePeriodId();

    if (direction === "income") {
      category = "income";
    } else if (category === "income") {
      category = "food";
    }

    const nextTransactions = [
      {
        id: createTransactionId(),
        description,
        category,
        amount: direction === "income" ? amount : -amount,
        enteredAmount: direction === "income" ? enteredAmount : -enteredAmount,
        enteredCurrency,
        ...(allowancePeriodId ? { allowancePeriodId } : {}),
        date: getLocalDateString(),
      },
      ...transactions,
    ];

    if (!persistTransactions(nextTransactions)) {
      return;
    }

    transactions = nextTransactions;
    renderTransactions();
    rows.scrollTop = 0;
    addForm.reset();
    addDialog.close();
    showStatus(status, "Transaction added.", false);
  }

  function loadAndRenderTransactions() {
    try {
      transactions = readTransactions();
      renderTransactions();
    } catch (error) {
      transactions = [];
      renderTransactions();
      showStatus(
        status,
        "Your transactions could not be loaded. Check browser storage and try again.",
        true,
      );
      console.error("Could not load transactions.", error);
    }
  }

  addButton.addEventListener("click", () => {
    showStatus(addStatus, "", false);
    addForm.reset();
    addDialog.showModal();
  });

  connectButton.addEventListener("click", () => connectDialog.showModal());
  addForm.addEventListener("submit", handleAddTransaction);
  addDialog.querySelectorAll("[data-close-add-transaction]").forEach((button) => {
    button.addEventListener("click", () => addDialog.close());
  });
  connectDialog.querySelectorAll("[data-close-connect]").forEach((button) => {
    button.addEventListener("click", () => connectDialog.close());
  });

  window.addEventListener("resize", setResponsiveLayout, { passive: true });
  window.addEventListener("load", setResponsiveLayout, { once: true });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      loadAndRenderTransactions();
    } else if (event.key === settingsKey) {
      renderTransactions();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      renderTransactions();
      scheduleCalendarDateCheck();
    }
  });
  document.addEventListener(window.BrokeBrilliantCurrency.eventName, renderTransactions);

  setResponsiveLayout();
  loadAndRenderTransactions();
  scheduleCalendarDateCheck();
})();

(() => {
  const app = document.querySelector("[data-bills-app]");

  if (!app) {
    return;
  }

  const storageKey = "broke-but-brilliant.bills.v1";
  const header = app.querySelector(".bills-header");
  const wordmark = app.querySelector(".bills-wordmark");
  const machineStage = app.querySelector(".bills-machine-stage");
  const rows = app.querySelector("[data-bill-rows]");
  const status = app.querySelector("[data-bills-status]");
  const addButton = app.querySelector("[data-add-bill]");
  const dialog = document.querySelector("[data-add-bill-dialog]");
  const form = document.querySelector("[data-add-bill-form]");
  const formStatus = document.querySelector("[data-add-bill-status]");
  let bills = [];

  const priorities = [
    { value: "high", label: "High" },
    { value: "medium", label: "Medium" },
    { value: "low", label: "Low" },
  ];

  function defaultBills() {
    return [];
  }

  function isValidBill(bill) {
    return Boolean(
      bill &&
        typeof bill.id === "string" &&
        typeof bill.name === "string" &&
        bill.name.trim() &&
        typeof bill.detail === "string" &&
        bill.detail.trim() &&
        Number.isFinite(bill.amount) &&
        bill.amount > 0 &&
        priorities.some((priority) => priority.value === bill.priority) &&
        typeof bill.paid === "boolean",
    );
  }

  function readBills() {
    const stored = window.localStorage.getItem(storageKey);

    if (stored === null) {
      return defaultBills();
    }

    const parsed = JSON.parse(stored);

    if (!Array.isArray(parsed) || !parsed.every(isValidBill)) {
      throw new Error("Stored bills data has an invalid format.");
    }

    return parsed;
  }

  function showStatus(element, message, isError) {
    element.textContent = message;
    element.dataset.error = String(isError);
  }

  function formatAmount(amount) {
    return window.BrokeBrilliantCurrency.format(amount, "USD");
  }

  function renderBills() {
    const reactPages = window.BrokeBrilliantReactPages;

    if (reactPages && typeof reactPages.renderBills === "function") {
      reactPages.renderBills(bills.map((bill) => ({
        ...bill,
        amountText: formatAmount(bill.amount),
      })));
      showStatus(status, "", false);
      return;
    }

    rows.replaceChildren();

    if (bills.length === 0) {
      const emptyState = document.createElement("li");
      emptyState.className = "bill-row-empty";
      emptyState.textContent = "No bills yet. Add one to get started.";
      rows.append(emptyState);
      showStatus(status, "", false);
      return;
    }

    bills.forEach((bill) => {
      const row = document.createElement("li");
      const copy = document.createElement("span");
      const name = document.createElement("strong");
      const detail = document.createElement("small");
      const amount = document.createElement("strong");
      const priorityWrap = document.createElement("span");
      const prioritySelect = document.createElement("select");
      const chevron = document.createElement("span");
      const chevronImage = document.createElement("img");
      const paidToggle = document.createElement("button");

      row.className = "bills-bill-row";
      row.dataset.billId = bill.id;

      copy.className = "bill-copy";
      name.className = "bill-name";
      name.textContent = bill.name;
      detail.className = "bill-detail";
      detail.textContent = bill.detail;
      copy.append(name, detail);

      amount.className = "bill-amount";
      amount.textContent = formatAmount(bill.amount);

      priorityWrap.className = "bill-priority-wrap";
      prioritySelect.className = "bill-priority-select";
      prioritySelect.dataset.billPriority = bill.id;
      prioritySelect.dataset.priority = bill.priority;
      prioritySelect.setAttribute("aria-label", `${bill.name} priority`);

      priorities.forEach((priority) => {
        const option = document.createElement("option");

        option.value = priority.value;
        option.textContent = priority.label;
        prioritySelect.append(option);
      });

      prioritySelect.value = bill.priority;
      chevron.className = "bill-priority-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevronImage.src = "assets/bills-dropdown-chevron.svg";
      chevronImage.alt = "";
      chevron.append(chevronImage);
      priorityWrap.append(prioritySelect, chevron);

      paidToggle.className = "bill-paid-toggle";
      paidToggle.type = "button";
      paidToggle.dataset.billPaid = bill.id;
      paidToggle.setAttribute("role", "checkbox");
      paidToggle.setAttribute("aria-checked", String(bill.paid));
      paidToggle.setAttribute("aria-label", `${bill.name} paid`);

      if (bill.paid) {
        const checkedFill = document.createElement("img");
        checkedFill.src = "assets/bills-checked-fill.svg";
        checkedFill.alt = "";
        paidToggle.append(checkedFill);
      }

      row.append(copy, amount, priorityWrap, paidToggle);
      rows.append(row);
    });

    showStatus(status, "", false);
  }

  function setResponsiveLayout() {
    const viewportWidth = window.innerWidth;
    const headerWidth = header.clientWidth;
    let wordmarkLeft;
    let wordmarkTop = 0;
    let scale;

    if (viewportWidth >= 1240) {
      wordmarkLeft = 0;
      scale = 1;
    } else if (viewportWidth > 700) {
      const contentLeft = 140;
      scale = Math.min(1, Math.max(0.18, (headerWidth - contentLeft - 206) / 524));
      wordmarkLeft = contentLeft - 415.19 * scale;
    } else {
      scale = Math.min(1, Math.max(0.18, (headerWidth - 8) / 524));
      const contentLeft = (headerWidth - 524 * scale) / 2;
      wordmarkLeft = contentLeft - 415.19 * scale;
      wordmarkTop = 76;
    }

    wordmark.style.left = `${wordmarkLeft}px`;
    wordmark.style.top = `${wordmarkTop}px`;
    wordmark.style.setProperty("--bills-wordmark-scale", String(scale));
    header.style.setProperty(
      "--bills-responsive-height",
      `${wordmarkTop + 160 * scale + 8}px`,
    );
    const machineScale = Math.min(1.14, machineStage.clientWidth / 468);
    machineStage.style.setProperty("--bills-machine-scale", String(machineScale));
    const billsLayout = machineStage.closest(".bills-layout");
    if (billsLayout) {
      billsLayout.style.setProperty("--bills-machine-scale", String(machineScale));
    }
  }

  function makeBillId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function persistBills(nextBills, feedbackElement) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextBills));
      return true;
    } catch (error) {
      showStatus(feedbackElement, "Your bill changes could not be saved in this browser.", true);
      console.error("Could not save bills.", error);
      return false;
    }
  }

  function handleAddBill(event) {
    event.preventDefault();
    const name = form.elements.namedItem("name").value.trim();
    const detail = form.elements.namedItem("detail").value.trim();
    const enteredAmount = Math.round(Number(form.elements.namedItem("amount").value) * 100) / 100;
    const priority = form.elements.namedItem("priority").value;

    if (!name || !detail || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      showStatus(formStatus, "Enter a bill name, due date, and valid amount.", true);
      return;
    }

    const convertedAmount = window.BrokeBrilliantCurrency.convert(
      enteredAmount,
      window.BrokeBrilliantCurrency.getCurrency(),
      "USD",
    );

    if (convertedAmount === null) {
      showStatus(formStatus, "Exchange rates are still loading. Try adding this bill again shortly.", true);
      return;
    }

    const amount = convertedAmount;

    const nextBills = [
      ...bills,
      { id: makeBillId(), name, detail, amount, priority, paid: false },
    ];

    if (!persistBills(nextBills, formStatus)) {
      return;
    }

    bills = nextBills;
    renderBills();
    form.reset();
    dialog.close();
    showStatus(status, "Bill added.", false);
    window.requestAnimationFrame(() => {
      if (rows.lastElementChild) {
        rows.lastElementChild.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function handlePriorityChange(event) {
    const select = event.target.closest("[data-bill-priority]");

    if (!select) {
      return;
    }

    const bill = bills.find((item) => item.id === select.dataset.billPriority);
    const priority = select.value;

    if (!bill || !priorities.some((item) => item.value === priority)) {
      showStatus(status, "That bill priority could not be updated.", true);
      return;
    }

    const nextBills = bills.map((item) =>
      item.id === bill.id ? { ...item, priority } : item,
    );

    if (!persistBills(nextBills, status)) {
      select.value = bill.priority;
      return;
    }

    bills = nextBills;
    renderBills();
    showStatus(status, "", false);
  }

  function handlePaidToggle(event) {
    const button = event.target.closest("[data-bill-paid]");

    if (!button) {
      return;
    }

    const bill = bills.find((item) => item.id === button.dataset.billPaid);

    if (!bill) {
      showStatus(status, "That bill could not be updated.", true);
      return;
    }

    const paid = !bill.paid;
    const nextBills = bills.map((item) =>
      item.id === bill.id ? { ...item, paid } : item,
    );

    if (!persistBills(nextBills, status)) {
      return;
    }

    bills = nextBills;
    renderBills();
    showStatus(status, "", false);
  }

  function loadAndRenderBills() {
    try {
      bills = readBills();
      renderBills();
    } catch (error) {
      bills = [];
      renderBills();
      showStatus(
        status,
        "Your bills could not be loaded. Check browser storage and try again.",
        true,
      );
      console.error("Could not load bills.", error);
    }
  }

  addButton.addEventListener("click", () => {
    form.reset();
    showStatus(formStatus, "", false);
    dialog.showModal();
  });

  form.addEventListener("submit", handleAddBill);
  rows.addEventListener("change", handlePriorityChange);
  rows.addEventListener("click", handlePaidToggle);
  dialog.querySelectorAll("[data-close-add-bill]").forEach((button) => {
    button.addEventListener("click", () => dialog.close());
  });

  window.addEventListener("resize", setResponsiveLayout, { passive: true });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      loadAndRenderBills();
    }
  });
  document.addEventListener(window.BrokeBrilliantCurrency.eventName, renderBills);

  setResponsiveLayout();
  loadAndRenderBills();
})();

(() => {
  const app = document.querySelector("[data-settings-app]");

  if (!app) {
    return;
  }

  const storageKey = "broke-but-brilliant.settings.v1";
  const profileForm = app.querySelector("[data-settings-profile-form]");
  const currencyForm = app.querySelector("[data-settings-currency-form]");
  const currencySelect = currencyForm.elements.namedItem("currency");
  const currencyCode = app.querySelector("[data-currency-code]");
  const monthLabel = app.querySelector("[data-calendar-month]");
  const calendarDays = app.querySelector("[data-calendar-days]");
  const previousMonthButton = app.querySelector("[data-calendar-previous]");
  const nextMonthButton = app.querySelector("[data-calendar-next]");
  const resetDialog = app.querySelector("[data-reset-dialog]");
  const status = app.querySelector("[data-settings-status]");
  let settings;
  let calendarDateTimer;

  function getLocalDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function defaultSettings() {
    const today = getLocalDateString();

    return {
      profile: { displayName: "", email: "", course: "" },
      resetCycle: "month",
      currency: "INR",
      calendarMonth: today.slice(0, 7),
      selectedDate: today,
      calendarAutoDate: today,
    };
  }

  function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    );
  }

  function readSettings() {
    const stored = window.localStorage.getItem(storageKey);

    if (stored === null) {
      return defaultSettings();
    }

    const parsed = JSON.parse(stored);
    const validCurrencies = ["USD", "INR", "EUR", "GBP"];

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.profile ||
      typeof parsed.profile.displayName !== "string" ||
      typeof parsed.profile.email !== "string" ||
      typeof parsed.profile.course !== "string" ||
      !["15days", "month"].includes(parsed.resetCycle) ||
      !validCurrencies.includes(parsed.currency) ||
      !/^\d{4}-\d{2}$/.test(parsed.calendarMonth) ||
      !isValidDate(parsed.selectedDate) ||
      (
        parsed.calendarAutoDate !== undefined &&
        parsed.calendarAutoDate !== "" &&
        !isValidDate(parsed.calendarAutoDate)
      )
    ) {
      throw new Error("Stored settings have an invalid format.");
    }

    const [year, month] = parsed.calendarMonth.split("-").map(Number);

    if (month < 1 || month > 12 || year < 1) {
      throw new Error("Stored calendar month is invalid.");
    }

    return {
      ...parsed,
      calendarAutoDate: parsed.calendarAutoDate || "",
    };
  }

  function showStatus(message, isError) {
    status.textContent = message;
    status.dataset.error = String(isError);
  }

  function saveSettings(nextSettings, message) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextSettings));
      settings = nextSettings;
      showStatus(message, false);
      return true;
    } catch (error) {
      showStatus("Your settings could not be saved in this browser.", true);
      console.error("Could not save settings.", error);
      return false;
    }
  }

  function renderProfile() {
    profileForm.elements.namedItem("displayName").value = settings.profile.displayName;
    profileForm.elements.namedItem("email").value = settings.profile.email;
    profileForm.elements.namedItem("course").value = settings.profile.course;
    profileForm
      .querySelector(`input[name="resetCycle"][value="${settings.resetCycle}"]`)
      .checked = true;
  }

  function renderCalendar() {
    const [year, month] = settings.calendarMonth.split("-").map(Number);
    const monthDate = new Date(year, month - 1, 1);
    const monthName = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(monthDate);
    const firstDay = (monthDate.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const cellCount = Math.ceil((firstDay + daysInMonth) / 7) * 7;

    monthLabel.textContent = monthName;
    monthLabel.setAttribute("aria-label", monthName);
    calendarDays.setAttribute("aria-label", `${monthName} calendar days`);
    calendarDays.replaceChildren();

    for (let index = 0; index < cellCount; index += 1) {
      const day = index - firstDay + 1;

      if (day < 1 || day > daysInMonth) {
        const emptyCell = document.createElement("span");
        emptyCell.setAttribute("aria-hidden", "true");
        calendarDays.append(emptyCell);
        continue;
      }

      const button = document.createElement("button");
      const dateValue = `${settings.calendarMonth}-${String(day).padStart(2, "0")}`;
      const isSelected = dateValue === settings.selectedDate;

      button.type = "button";
      button.textContent = String(day);
      button.dataset.calendarDate = dateValue;
      button.setAttribute("aria-label", new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
      }).format(new Date(year, month - 1, day)));
      button.setAttribute("aria-pressed", String(isSelected));
      calendarDays.append(button);
    }
  }

  function renderSettings() {
    renderProfile();
    currencySelect.value = settings.currency;
    currencyCode.textContent = settings.currency;
    renderCalendar();
  }

  function synchronizeCalendarDate() {
    const today = getLocalDateString();

    if (settings.calendarAutoDate === today) {
      return;
    }

    const nextSettings = {
      ...settings,
      calendarMonth: today.slice(0, 7),
      selectedDate: today,
      calendarAutoDate: today,
    };

    if (saveSettings(nextSettings, "")) {
      renderCalendar();
    }
  }

  function scheduleCalendarDateCheck() {
    window.clearTimeout(calendarDateTimer);
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );

    calendarDateTimer = window.setTimeout(() => {
      synchronizeCalendarDate();
      scheduleCalendarDateCheck();
    }, nextMidnight.getTime() - now.getTime() + 50);
  }

  function setCalendarMonth(offset) {
    const [year, month] = settings.calendarMonth.split("-").map(Number);
    const nextMonth = new Date(year, month - 1 + offset, 1);
    const nextSettings = {
      ...settings,
      calendarMonth: `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}`,
    };

    if (saveSettings(nextSettings, "")) {
      renderCalendar();
    }
  }

  function loadSettings() {
    try {
      settings = readSettings();
      synchronizeCalendarDate();
      renderSettings();
      scheduleCalendarDateCheck();
      return true;
    } catch (error) {
      showStatus("Your settings could not be loaded. Check browser storage and try again.", true);
      console.error("Could not load settings.", error);
      return false;
    }
  }

  function resetDashboardData() {
    const values = [
      [
        "broke-but-brilliant.finance.v1",
        JSON.stringify({ allowance: 0, periodId: "", transactions: [] }),
      ],
      ["broke-but-brilliant.savings.v1", "[]"],
      ["broke-but-brilliant.transactions.v1", "[]"],
      ["broke-but-brilliant.bills.v1", "[]"],
    ];

    try {
      values.forEach(([key, value]) => window.localStorage.setItem(key, value));
      resetDialog.close();
      showStatus("Your budget data has been cleared.", false);
    } catch (error) {
      showStatus("Your data could not be fully cleared. Check browser storage and try again.", true);
      console.error("Could not reset dashboard data.", error);
    }
  }

  if (!loadSettings()) {
    return;
  }

  profileForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (!profileForm.reportValidity()) {
      return;
    }

    const nextSettings = {
      ...settings,
      profile: {
        displayName: profileForm.elements.namedItem("displayName").value.trim(),
        email: profileForm.elements.namedItem("email").value.trim(),
        course: profileForm.elements.namedItem("course").value.trim(),
      },
      resetCycle: profileForm.querySelector('input[name="resetCycle"]:checked').value,
    };

    saveSettings(nextSettings, "Profile saved.");
  });

  currencySelect.addEventListener("change", () => {
    currencyCode.textContent = currencySelect.value;
  });

  currencyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currency = currencySelect.value;
    showStatus("Refreshing live exchange rates...", false);

    try {
      await window.BrokeBrilliantCurrency.refreshRates();
    } catch (error) {
      currencySelect.value = settings.currency;
      currencyCode.textContent = settings.currency;
      showStatus("Live exchange rates could not be loaded. Your currency was not changed.", true);
      return;
    }

    if (saveSettings({ ...settings, currency }, "Currency preference saved.")) {
      window.BrokeBrilliantCurrency.selectCurrency(currency);
    } else {
      currencySelect.value = settings.currency;
      currencyCode.textContent = settings.currency;
    }
  });

  previousMonthButton.addEventListener("click", () => setCalendarMonth(-1));
  nextMonthButton.addEventListener("click", () => setCalendarMonth(1));

  calendarDays.addEventListener("click", (event) => {
    const dayButton = event.target.closest("[data-calendar-date]");

    if (!dayButton) {
      return;
    }

    const nextSettings = {
      ...settings,
      selectedDate: dayButton.dataset.calendarDate,
    };

    if (saveSettings(nextSettings, "Calendar date saved.")) {
      renderCalendar();
    }
  });

  app.querySelector("[data-open-reset-dialog]").addEventListener("click", () => {
    resetDialog.showModal();
  });

  app.querySelector("[data-cancel-reset]").addEventListener("click", () => {
    resetDialog.close();
  });

  app.querySelector("[data-confirm-reset]").addEventListener("click", resetDashboardData);

  window.addEventListener("resize", setResponsiveLayout, { passive: true });

  function setResponsiveLayout() {
    const viewportWidth = window.innerWidth;
    const header = app.querySelector(".settings-header");
    const wordmark = app.querySelector(".settings-wordmark");
    const headerWidth = header.clientWidth;
    const artworkWidth = 825.34;
    const artworkLeft = 264.66;
    let scale;
    let left;
    let top = 0;

    if (viewportWidth >= 1360) {
      scale = 1;
      left = 0;
    } else if (viewportWidth > 700) {
      const availableLeft = 132;
      const availableRight = headerWidth - 206;
      const availableWidth = Math.max(0, availableRight - availableLeft);
      scale = Math.min(1, Math.max(0.18, availableWidth / artworkWidth));
      left = availableLeft + (availableWidth - artworkWidth * scale) / 2 - artworkLeft * scale;
    } else {
      scale = Math.min(1, Math.max(0.18, (headerWidth - 8) / artworkWidth));
      left = (headerWidth - artworkWidth * scale) / 2 - artworkLeft * scale;
      top = 76;
      header.style.setProperty(
        "--settings-header-height",
        `${Math.max(160, top + 160 * scale + 8)}px`,
      );
    }

    wordmark.style.left = `${left}px`;
    wordmark.style.top = `${top}px`;
    wordmark.style.setProperty("--settings-title-scale", String(scale));
  }

  setResponsiveLayout();
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      loadSettings();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      synchronizeCalendarDate();
      scheduleCalendarDateCheck();
    }
  });
})();

(() => {
  const profileName = document.querySelector("[data-profile-name]");

  if (!profileName) {
    return;
  }

  const storageKey = "broke-but-brilliant.settings.v1";

  function renderProfileName() {
    try {
      const stored = window.localStorage.getItem(storageKey);

      if (stored === null) {
        profileName.textContent = "friend";
        return;
      }

      const settings = JSON.parse(stored);
      const name = settings && settings.profile && settings.profile.displayName;
      profileName.textContent = typeof name === "string" && name.trim() ? name : "friend";
    } catch (error) {
      console.error("Could not load the saved display name.", error);
    }
  }

  renderProfileName();
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      renderProfileName();
    }
  });
})();

(() => {
  const dashboard = document.querySelector(".dashboard-grid");

  if (!dashboard) {
    return;
  }

  const currentDateLabel = document.querySelector("[data-current-date]");
  const keys = {
    savings: "broke-but-brilliant.savings.v1",
    bills: "broke-but-brilliant.bills.v1",
    transactions: "broke-but-brilliant.transactions.v1",
    finance: "broke-but-brilliant.finance.v1",
    settings: "broke-but-brilliant.settings.v1",
  };
  let currentDateTimer;
  const categoryLabels = {
    food: "Food & Drink",
    income: "Income",
    books: "Books",
    groceries: "Groceries",
    shopping: "Shopping",
    transport: "Transport",
    education: "Education",
    other: "Other",
  };
  const categoryIcons = {
    food: "assets/coffee-icon.svg",
    income: "assets/tutoring-icon.svg",
    books: "assets/textbook-icon.svg",
    groceries: "assets/groceries-icon.svg",
  };

  function readStoredValue(key, label, isValid) {
    const stored = window.localStorage.getItem(key);

    if (stored === null) {
      return { present: false, value: null, error: null };
    }

    let value;

    try {
      value = JSON.parse(stored);
    } catch (error) {
      console.error(`Could not read saved ${label} for the dashboard.`, error);
      return { present: true, value: null, error };
    }

    if (!isValid(value)) {
      const error = new Error(`Saved ${label} data has an unexpected format.`);
      console.error(`Could not read saved ${label} for the dashboard.`, error);
      return { present: true, value: null, error };
    }

    return { present: true, value, error: null };
  }

  function isSavingsGoal(value) {
    return value
      && typeof value.name === "string"
      && Number.isFinite(value.saved)
      && Number.isFinite(value.target);
  }

  function isBill(value) {
    return value
      && typeof value.name === "string"
      && typeof value.detail === "string"
      && Number.isFinite(value.amount)
      && typeof value.paid === "boolean";
  }

  function isPageTransaction(value) {
    return value
      && typeof value.description === "string"
      && typeof value.category === "string"
      && Number.isFinite(value.amount)
      && typeof value.date === "string"
      && (value.enteredAmount === undefined || Number.isFinite(value.enteredAmount))
      && (value.enteredCurrency === undefined || ["USD", "INR", "EUR", "GBP"].includes(value.enteredCurrency))
      && (value.allowancePeriodId === undefined || typeof value.allowancePeriodId === "string");
  }

  function isFinanceState(value) {
    return value
      && Number.isFinite(value.allowance)
      && typeof value.periodId === "string"
      && Array.isArray(value.transactions)
      && value.transactions.every((transaction) => (
        transaction
        && typeof transaction.description === "string"
        && Number.isFinite(transaction.amount)
        && typeof transaction.createdAt === "string"
      ));
  }

  function money(value, baseCurrency) {
    return window.BrokeBrilliantCurrency.format(value, baseCurrency || "USD");
  }

  function renderCurrentDate() {
    const today = new Date();
    currentDateLabel.textContent = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(today);
    currentDateLabel.dateTime = getLocalDateString(today);
  }

  function scheduleCurrentDateUpdate() {
    window.clearTimeout(currentDateTimer);
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );

    currentDateTimer = window.setTimeout(() => {
      renderCurrentDate();
      renderDashboard();
      scheduleCurrentDateUpdate();
    }, nextMidnight.getTime() - now.getTime() + 50);
  }

  function emptyState(message) {
    const element = document.createElement("span");
    element.className = "dashboard-empty-state";
    element.textContent = message;
    return element;
  }

  function renderSavings(result) {
    const balance = dashboard.querySelector(".savings-card .balance");
    const body = dashboard.querySelector(".savings-body");

    if (!result.present) {
      balance.textContent = money(0);
      body.replaceChildren(emptyState("No savings goals yet."));
      return;
    }

    if (result.error) {
      balance.textContent = "Unavailable";
      body.replaceChildren(emptyState("Savings data could not be loaded."));
      return;
    }

    const goals = result.value;
    const total = goals.reduce((sum, goal) => sum + goal.saved, 0);
    balance.textContent = money(total);
    body.replaceChildren();

    if (goals.length === 0) {
      body.append(emptyState("No savings goals yet."));
      return;
    }

    goals.forEach((goal, index) => {
      const goalRow = document.createElement("span");
      goalRow.className = "goal";

      const label = document.createElement("span");
      label.className = "goal-label";
      const name = document.createElement("strong");
      name.textContent = goal.name;
      const target = document.createElement("span");
      target.textContent = `${money(goal.saved)} / ${money(goal.target)}`;
      label.append(name, target);

      const progress = document.createElement("span");
      progress.className = "progress";
      const fill = document.createElement("span");
      fill.className = index % 2 === 1 ? "progress-gold" : "progress-green";
      const percentage = goal.target > 0
        ? Math.min(100, Math.max(0, (goal.saved / goal.target) * 100))
        : 0;
      fill.style.width = `${percentage}%`;
      progress.append(fill);
      goalRow.append(label, progress);
      body.append(goalRow);
    });
  }

  function renderBills(result) {
    const list = dashboard.querySelector(".bill-list");
    const duePill = dashboard.querySelector(".due-pill");

    if (!result.present) {
      duePill.textContent = "0 due soon";
      list.replaceChildren(emptyState("No bills yet."));
      return;
    }

    if (result.error) {
      duePill.textContent = "Bills unavailable";
      list.replaceChildren(emptyState("Bills could not be loaded."));
      return;
    }

    const bills = result.value;
    const unpaidCount = bills.filter((bill) => !bill.paid).length;
    duePill.textContent = `${unpaidCount} due soon`;
    list.replaceChildren();

    if (bills.length === 0) {
      list.append(emptyState("No bills yet."));
      return;
    }

    bills.forEach((bill) => {
      const row = document.createElement("span");
      row.className = bill.paid ? "bill-row paid-bill" : "bill-row";

      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = bill.name;
      const detail = document.createElement("small");
      detail.textContent = bill.detail;
      details.append(name, detail);

      const total = document.createElement("strong");
      total.textContent = money(bill.amount);
      row.append(details, total);
      list.append(row);
    });
  }

  function formatDate(value) {
    const dateValue = value.includes("T") ? value : `${value}T12:00:00`;
    const date = new Date(dateValue);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(date);
  }

  function parseTransactionDate(value) {
    return new Date(value.includes("T") ? value : `${value}T12:00:00`);
  }

  function getLocalDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function getTransactionDate(value) {
    const date = parseTransactionDate(value);
    return Number.isNaN(date.getTime()) ? null : getLocalDateString(date);
  }

  function isValidCalendarDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year
      && date.getMonth() === month - 1
      && date.getDate() === day;
  }

  function getSelectedCalendarDate() {
    const result = readStoredValue(
      keys.settings,
      "calendar selection",
      (value) => value && isValidCalendarDate(value.selectedDate),
    );

    if (result.error) {
      return { value: null, error: result.error };
    }

    const today = getLocalDateString(new Date());
    if (result.present && result.value.calendarAutoDate !== today) {
      const nextSettings = {
        ...result.value,
        calendarMonth: today.slice(0, 7),
        selectedDate: today,
        calendarAutoDate: today,
      };

      try {
        window.localStorage.setItem(keys.settings, JSON.stringify(nextSettings));
      } catch (error) {
        console.error("Could not update the calendar date for today.", error);
        return { value: null, error };
      }

      return { value: today, error: null };
    }

    return {
      value: result.present ? result.value.selectedDate : today,
      error: null,
    };
  }

  function getDashboardTransactions(financeData, pageData) {
    if (pageData.error) {
      return { present: true, error: pageData.error, value: [] };
    }

    if (financeData.error && (!pageData.present || pageData.value.length === 0)) {
      return { present: true, error: financeData.error, value: [] };
    }

    if (pageData.present && pageData.value.length > 0) {
      return {
        present: true,
        error: null,
        value: pageData.value.map((transaction) => ({
          description: transaction.description,
          category: transaction.category,
          amount: transaction.amount,
          date: transaction.date,
          baseCurrency: "USD",
          enteredAmount: transaction.enteredAmount,
          enteredCurrency: transaction.enteredCurrency,
        })),
      };
    }

    if (financeData.present && !financeData.error) {
      const transactions = financeData.value.transactions
        .filter((transaction) => transaction.periodId === financeData.value.periodId)
        .map((transaction) => ({
          description: transaction.description,
          category: "other",
          amount: -Math.abs(transaction.amount),
          date: transaction.createdAt,
          baseCurrency: "INR",
        }));

      return { present: true, error: null, value: transactions };
    }

    if (pageData.present || financeData.present) {
      return { present: true, error: null, value: [] };
    }

    return { present: false, error: null, value: [] };
  }

  function renderAllowanceProgress(result, pageTransactions, savingsData, billsData) {
    function publishProgress(state) {
      const reactDashboard = window.BrokeBrilliantReactDashboard;

      if (reactDashboard && typeof reactDashboard.updateAllowanceProgress === "function") {
        reactDashboard.updateAllowanceProgress(state);
        return;
      }

      const progress = dashboard.querySelector("[data-allowance-progress]");
      const remainingLabel = progress && progress.querySelector("[data-allowance-remaining]");
      const fill = progress && progress.querySelector("[data-allowance-progress-fill]");

      if (!progress || !remainingLabel || !fill) {
        return;
      }

      remainingLabel.textContent = state.remainingText;
      fill.style.width = `${state.percentage}%`;
      progress.setAttribute("aria-valuenow", String(Math.round(state.percentage)));
      progress.setAttribute("aria-valuetext", state.ariaValueText);
    }

    function showUnavailable(error) {
      publishProgress({
        remainingText: "Unavailable",
        percentage: 0,
        ariaValueText: "Allowance spending could not be calculated",
      });
      if (error) {
        console.error("Could not calculate the remaining allowance.", error);
      }
    }

    if (!result.present) {
      publishProgress({
        remainingText: "Set an allowance",
        percentage: 0,
        ariaValueText: "No allowance set",
      });
      return;
    }

    if (result.error) {
      showUnavailable(result.error);
      return;
    }

    if (pageTransactions.error) {
      showUnavailable(pageTransactions.error);
      return;
    }

    if (savingsData.error) {
      showUnavailable(savingsData.error);
      return;
    }

    if (billsData.error) {
      showUnavailable(billsData.error);
      return;
    }

    const state = result.value;
    const allowanceCents = Math.round(state.allowance * 100);
    let spentCents = state.transactions
      .filter((transaction) => transaction.periodId === state.periodId)
      .reduce((total, transaction) => total + Math.round(transaction.amount * 100), 0);

    function applyAdjustment(amount, currency, direction) {
      if (amount === 0) {
        return true;
      }

      const amountInr = window.BrokeBrilliantCurrency.convert(amount, currency, "INR");

      if (amountInr === null) {
        showUnavailable(new Error(`Exchange rates are not available for ${currency}.`));
        return false;
      }

      spentCents += Math.round(amountInr * 100) * direction;
      return true;
    }

    if (pageTransactions.present) {
      const currentMonth = getLocalDateString(new Date()).slice(0, 7);
      const currentPeriodTransactions = pageTransactions.value.filter((transaction) => (
        transaction.amount !== 0
        && (transaction.allowancePeriodId === undefined
          ? transaction.date.slice(0, 7) === currentMonth
          : transaction.allowancePeriodId === state.periodId)
      ));

      for (const transaction of currentPeriodTransactions) {
        const amount = Number.isFinite(transaction.enteredAmount)
          ? Math.abs(transaction.enteredAmount)
          : Math.abs(transaction.amount);
        const currency = transaction.enteredCurrency || "USD";

        if (!applyAdjustment(amount, currency, transaction.amount < 0 ? 1 : -1)) {
          return;
        }
      }
    }

    if (savingsData.present) {
      for (const goal of savingsData.value) {
        if (!applyAdjustment(goal.saved, "USD", 1)) {
          return;
        }
      }
    }

    if (billsData.present) {
      for (const bill of billsData.value.filter((item) => item.paid)) {
        if (!applyAdjustment(bill.amount, "USD", 1)) {
          return;
        }
      }
    }

    const remainingCents = Math.max(0, allowanceCents - spentCents);
    const remaining = remainingCents / 100;
    const percentage = allowanceCents > 0
      ? Math.min(100, Math.round((remainingCents * 10000) / allowanceCents) / 100)
      : 0;

    publishProgress({
      remainingText: allowanceCents > 0
        ? `${money(remaining, "INR")} / ${money(state.allowance, "INR")}`
        : "Set an allowance",
      percentage,
      ariaValueText: allowanceCents > 0
        ? `${money(remaining, "INR")} remaining out of ${money(state.allowance, "INR")} allowance`
        : "No allowance set",
    });
  }

  function renderTransactions(result) {
    const list = dashboard.querySelector(".transaction-list");
    const dateRange = dashboard.querySelector(".date-range");
    const calendarDate = getSelectedCalendarDate();

    if (calendarDate.error) {
      dateRange.textContent = "";
      list.replaceChildren(emptyState("The selected calendar date could not be loaded."));
      return;
    }

    const selectedDate = calendarDate.value;
    dateRange.textContent = formatDate(selectedDate);

    if (!result.present) {
      list.replaceChildren(emptyState("No transactions on this date."));
      return;
    }

    if (result.error) {
      list.replaceChildren(emptyState("Transactions could not be loaded."));
      return;
    }

    const transactions = result.value
      .filter((transaction) => getTransactionDate(transaction.date) === selectedDate)
      .slice()
      .sort((first, second) => parseTransactionDate(second.date) - parseTransactionDate(first.date));
    list.replaceChildren();

    if (transactions.length === 0) {
      list.append(emptyState("No transactions on this date."));
      return;
    }

    transactions.slice(0, 4).forEach((transaction) => {
      const row = document.createElement("span");
      row.className = "transaction-row";

      const icon = document.createElement("span");
      icon.className = "transaction-icon";
      if (transaction.category === "income") {
        icon.classList.add("yellow");
      }
      const image = document.createElement("img");
      image.src = categoryIcons[transaction.category] || "assets/transactions-icon.svg";
      image.alt = "";
      icon.append(image);

      const copy = document.createElement("span");
      copy.className = "transaction-copy";
      const description = document.createElement("strong");
      description.textContent = transaction.description;
      const details = document.createElement("small");
      details.textContent = `${formatDate(transaction.date)} · ${
        categoryLabels[transaction.category] || "Other"
      }`;
      copy.append(description, details);

      const value = document.createElement("strong");
      const isIncome = transaction.amount > 0;
      value.className = `amount ${isIncome ? "positive" : "negative"}`;
      const usesEnteredCurrency = transaction.enteredCurrency
        === window.BrokeBrilliantCurrency.getCurrency()
        && Number.isFinite(transaction.enteredAmount);
      const formattedAmount = usesEnteredCurrency
        ? money(Math.abs(transaction.enteredAmount), transaction.enteredCurrency)
        : money(Math.abs(transaction.amount), transaction.baseCurrency);
      value.textContent = `${isIncome ? "+" : "−"}${formattedAmount}`;
      row.append(icon, copy, value);
      list.append(row);
    });
  }

  function renderAdvice(result) {
    const note = dashboard.querySelector(".advice-note");
    const scrollbar = dashboard.querySelector(".advice-scrollbar");
    const reactPages = window.BrokeBrilliantReactPages;

    if (reactPages && typeof reactPages.renderDashboardAdvice === "function") {
      scrollbar.hidden = true;

      if (result.error || !result.present || result.value.length === 0) {
        reactPages.renderDashboardAdvice({
          message: result.error
            ? "Personalized advice is unavailable."
            : "No recent activity. Add transactions to get personalized advice.",
        });
        return;
      }

      const income = result.value
        .filter((transaction) => transaction.amount > 0)
        .reduce((sum, transaction) => sum + transaction.amount, 0);
      const spending = result.value
        .filter((transaction) => transaction.amount < 0)
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
      const items = [];

      if (income > 0) {
        items.push({
          category: "Earn · Keep building",
          message: `You brought in ${money(income)}. Consider putting some toward a savings goal.`,
        });
      }

      if (spending > 0) {
        items.push({
          category: "Spend · Stay aware",
          message: `You've recorded ${money(spending)} in expenses. Keep checking your remaining budget.`,
        });
      }

      if (items.length === 0) {
        reactPages.renderDashboardAdvice({
          message: "Keep tracking your money to build a useful picture of your habits.",
        });
        return;
      }

      reactPages.renderDashboardAdvice({ items });
      return;
    }

    note.replaceChildren();
    scrollbar.hidden = true;

    const subtitle = document.createElement("small");
    subtitle.textContent = "Based on your activity";
    note.append(subtitle);

    if (result.error || !result.present || result.value.length === 0) {
      const message = document.createElement("strong");
      message.textContent = result.error
        ? "Personalized advice is unavailable."
        : "No recent activity. Add transactions to get personalized advice.";
      note.append(message);
      return;
    }

    const income = result.value
      .filter((transaction) => transaction.amount > 0)
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    const spending = result.value
      .filter((transaction) => transaction.amount < 0)
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);

    if (income > 0) {
      const incomeCategory = document.createElement("strong");
      incomeCategory.className = "advice-category";
      incomeCategory.textContent = "Earn · Keep building";
      const incomeMessage = document.createElement("strong");
      incomeMessage.textContent = `You brought in ${money(income)}. Consider putting some toward a savings goal.`;
      note.append(incomeCategory, incomeMessage);
    }

    if (spending > 0) {
      const spendingCategory = document.createElement("strong");
      spendingCategory.className = "advice-category";
      spendingCategory.textContent = "Spend · Stay aware";
      const spendingMessage = document.createElement("strong");
      spendingMessage.textContent = `You've recorded ${money(spending)} in expenses. Keep checking your remaining budget.`;
      note.append(spendingCategory, spendingMessage);
    }

    if (income === 0 && spending === 0) {
      const message = document.createElement("strong");
      message.textContent = "Keep tracking your money to build a useful picture of your habits.";
      note.append(message);
    }
  }

  function renderDashboard() {
    const savings = readStoredValue(
      keys.savings,
      "savings goals",
      (value) => Array.isArray(value) && value.every(isSavingsGoal),
    );
    const bills = readStoredValue(
      keys.bills,
      "bills",
      (value) => Array.isArray(value) && value.every(isBill),
    );
    const finance = readStoredValue(keys.finance, "allowance transactions", isFinanceState);
    const pageTransactions = readStoredValue(
      keys.transactions,
      "transactions",
      (value) => Array.isArray(value) && value.every(isPageTransaction),
    );
    const transactions = getDashboardTransactions(finance, pageTransactions);

    renderSavings(savings);
    renderBills(bills);
    renderAllowanceProgress(finance, pageTransactions, savings, bills);
    renderTransactions(transactions);
    renderAdvice(transactions);
  }

  renderCurrentDate();
  scheduleCurrentDateUpdate();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      renderCurrentDate();
      renderDashboard();
      scheduleCurrentDateUpdate();
    }
  });
  renderDashboard();
  document.addEventListener(window.BrokeBrilliantCurrency.eventName, renderDashboard);
  window.addEventListener("storage", (event) => {
    if (Object.values(keys).includes(event.key) || event.key === null) {
      renderDashboard();
    }
  });
})();

(() => {
  const app = document.querySelector("[data-advice-app]");

  if (!app) {
    return;
  }

  const storageKeys = {
    transactions: "broke-but-brilliant.transactions.v1",
    finance: "broke-but-brilliant.finance.v1",
    savings: "broke-but-brilliant.savings.v1",
    bills: "broke-but-brilliant.bills.v1",
  };
  const currency = window.BrokeBrilliantCurrency;
  const reactPages = window.BrokeBrilliantReactPages;

  function readStored(key, label, isValid) {
    const stored = window.localStorage.getItem(key);

    if (stored === null) {
      return null;
    }

    let value;
    try {
      value = JSON.parse(stored);
    } catch (error) {
      throw new Error(`Saved ${label} data could not be parsed: ${error.message}`);
    }

    if (!isValid(value)) {
      throw new Error(`Saved ${label} data has an unexpected format.`);
    }

    return value;
  }

  function formatMoney(amount) {
    const formatted = currency.format(amount, "USD");

    if (formatted === "—") {
      const error = new Error("Exchange rates are not ready.");
      error.ratePending = true;
      throw error;
    }

    return formatted;
  }

  function renderFallback(advice) {
    const card = app.querySelector("[data-react-advice-root]");
    card.replaceChildren();

    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow";
    eyebrow.textContent = "Small moves, brighter money days";
    const heading = document.createElement("h1");
    heading.textContent = "Financial advice";
    const intro = document.createElement("p");
    intro.className = "destination-advice-intro";
    intro.textContent = "Ideas based on the income, spending, goals, and bills saved in this browser.";
    card.append(eyebrow, heading, intro);

    if (advice.status) {
      const status = document.createElement("p");
      status.className = "destination-advice-status";
      status.setAttribute("role", "status");
      status.textContent = advice.status;
      card.append(status);
    }

    if (advice.tips.length > 0) {
      const tips = document.createElement("div");
      tips.className = "destination-advice-tips";
      advice.tips.forEach((tip) => {
        const item = document.createElement("article");
        const title = document.createElement("h2");
        const detail = document.createElement("p");
        item.className = "destination-advice-tip";
        title.textContent = tip.title;
        detail.textContent = tip.detail;
        item.append(title, detail);
        tips.append(item);
      });
      card.append(tips);
    }

    const disclaimer = document.createElement("p");
    disclaimer.className = "destination-advice-disclaimer";
    disclaimer.textContent = "These suggestions are for general guidance and are based only on the information you have recorded.";
    const back = document.createElement("a");
    back.className = "destination-back";
    back.href = "index.html";
    back.textContent = "Back to dashboard";
    card.append(disclaimer, back);
  }

  function publishAdvice(advice) {
    if (reactPages && typeof reactPages.renderAdvicePage === "function") {
      reactPages.renderAdvicePage(advice);
    } else {
      renderFallback(advice);
    }
  }

  function renderAdvice() {
    try {
      const transactions = readStored(
        storageKeys.transactions,
        "transactions",
        (value) => Array.isArray(value) && value.every((item) => (
          item
          && typeof item.id === "string"
          && typeof item.description === "string"
          && typeof item.category === "string"
          && Number.isFinite(item.amount)
          && typeof item.date === "string"
          && Number.isFinite(Date.parse(`${item.date}T12:00:00`))
        )),
      ) || [];
      const finance = readStored(
        storageKeys.finance,
        "allowance",
        (value) => (
          value
          && Number.isFinite(value.allowance)
          && value.allowance >= 0
          && typeof value.periodId === "string"
          && Array.isArray(value.transactions)
          && value.transactions.every((item) => (
            item
            && typeof item.description === "string"
            && Number.isFinite(item.amount)
            && typeof item.createdAt === "string"
            && Number.isFinite(Date.parse(item.createdAt))
            && typeof item.periodId === "string"
          ))
        ),
      );
      const goals = readStored(
        storageKeys.savings,
        "saving goals",
        (value) => Array.isArray(value) && value.every((goal) => (
          goal
          && typeof goal.id === "string"
          && typeof goal.name === "string"
          && Number.isFinite(goal.saved)
          && goal.saved >= 0
          && Number.isFinite(goal.target)
          && goal.target > 0
        )),
      ) || [];
      const bills = readStored(
        storageKeys.bills,
        "bills",
        (value) => Array.isArray(value) && value.every((bill) => (
          bill
          && typeof bill.id === "string"
          && typeof bill.name === "string"
          && typeof bill.detail === "string"
          && Number.isFinite(bill.amount)
          && bill.amount > 0
          && ["high", "medium", "low"].includes(bill.priority)
          && typeof bill.paid === "boolean"
        )),
      ) || [];

      let allowance = 0;
      let income = 0;
      let spending = 0;
      const categorySpending = new Map();

      if (finance && finance.allowance > 0) {
        allowance = currency.convert(finance.allowance, "INR", "USD");
        if (allowance === null) {
          const error = new Error("Exchange rates are not ready.");
          error.ratePending = true;
          throw error;
        }
      }

      if (transactions.length > 0) {
        transactions.forEach((transaction) => {
          if (transaction.amount > 0) {
            income += transaction.amount;
          } else if (transaction.amount < 0) {
            const amount = Math.abs(transaction.amount);
            spending += amount;
            categorySpending.set(
              transaction.category,
              (categorySpending.get(transaction.category) || 0) + amount,
            );
          }
        });
      } else if (finance) {
        finance.transactions
          .filter((transaction) => transaction.periodId === finance.periodId)
          .forEach((transaction) => {
            const amount = currency.convert(transaction.amount, "INR", "USD");
            if (amount === null) {
              const error = new Error("Exchange rates are not ready.");
              error.ratePending = true;
              throw error;
            }
            spending += amount;
          });
      }

      const available = (allowance > 0 ? allowance : income) - spending;
      const unpaidBills = bills.filter((bill) => !bill.paid);
      const tips = [];

      if (available > 0) {
        const source = allowance > 0 ? "allowance" : "recorded income";
        const suggested = Math.min(available, Math.max(1, Math.round(available * 0.1)));
        const nextGoal = goals.find((goal) => goal.saved < goal.target);
        tips.push({
          title: `${formatMoney(available)} remains from your ${source}.`,
          detail: `Consider setting aside ${formatMoney(suggested)}${nextGoal ? ` toward ${nextGoal.name}` : " for a savings goal"}.`,
        });
      } else if (allowance > 0 || income > 0) {
        const source = allowance > 0 ? "allowance" : "recorded income";
        tips.push({
          title: "Your tracked spending has used your available amount.",
          detail: `Recorded expenses are ${formatMoney(Math.abs(available))} above your ${source}. Review flexible costs before choosing a savings amount.`,
        });
      } else if (spending > 0) {
        tips.push({
          title: "Add income to complete your cash-flow picture.",
          detail: `You have recorded ${formatMoney(spending)} in expenses, but no income or allowance.`,
        });
      } else {
        tips.push({
          title: "Start with a money snapshot.",
          detail: "Record income and expenses to get suggestions based on your cash flow.",
        });
      }

      if (unpaidBills.length > 0) {
        const billTotal = unpaidBills.reduce((sum, bill) => sum + bill.amount, 0);
        tips.push({
          title: `Plan for ${formatMoney(billTotal)} in unpaid bills.`,
          detail: `You have ${unpaidBills.length} unpaid ${unpaidBills.length === 1 ? "bill" : "bills"}. Cover them before deciding how much is safe to save.`,
        });
      } else if (categorySpending.size > 0) {
        const topCategory = [...categorySpending.entries()]
          .sort((first, second) => second[1] - first[1])[0];
        if (topCategory[0] !== "other") {
          const category = topCategory[0].replace(/\b\w/g, (letter) => letter.toUpperCase());
          tips.push({
            title: `${category} is your highest tracked spending category.`,
            detail: `You have spent ${formatMoney(topCategory[1])} there. A small weekly limit could free up money for your goals.`,
          });
        }
      }

      const nextGoal = goals
        .filter((goal) => goal.saved < goal.target)
        .sort((first, second) => (first.target - first.saved) - (second.target - second.saved))[0];

      if (nextGoal) {
        const remaining = nextGoal.target - nextGoal.saved;
        const progress = Math.round((nextGoal.saved / nextGoal.target) * 100);
        tips.push({
          title: `${nextGoal.name} is ${progress}% funded.`,
          detail: `${formatMoney(remaining)} remains. Choose a comfortable weekly amount to keep this goal moving.`,
        });
      } else if (goals.length === 0) {
        tips.push({
          title: "Give your savings a destination.",
          detail: "Add a goal and target amount to track progress toward something that matters to you.",
        });
      } else {
        tips.push({
          title: "All your current goals are funded.",
          detail: "Consider creating a new goal or keeping extra savings as a buffer for unexpected costs.",
        });
      }

      publishAdvice({
        status: "Tips refresh when your saved money activity changes.",
        tips: tips.slice(0, 3),
      });
    } catch (error) {
      if (error.ratePending) {
        publishAdvice({
          status: "Exchange rates are loading. Your advice will update when they are ready.",
          tips: [],
        });
        return;
      }

      console.error("Could not build personalized financial advice.", error);
      publishAdvice({
        status: "Saved money data could not be read. Check your saved data and try again.",
        tips: [],
      });
    }
  }

  window.addEventListener("storage", (event) => {
    if (event.key === null || Object.values(storageKeys).includes(event.key)) {
      renderAdvice();
    }
  });
  document.addEventListener(currency.eventName, renderAdvice);
  renderAdvice();
})();
