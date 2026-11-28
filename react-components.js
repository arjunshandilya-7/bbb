(() => {
  if (!window.React || !window.ReactDOM || typeof window.ReactDOM.createRoot !== "function") {
    console.error("React could not be loaded. Static brand artwork will remain visible.");
    return;
  }

  const { createElement, Fragment } = window.React;
  const savingGoalsRoot = createRoot("[data-saving-goals]");
  const billsRoot = createRoot("[data-bill-rows]");
  const transactionsRoot = createRoot("[data-transaction-rows]");
  const dashboardAdviceRoot = createRoot("[data-dashboard-advice-react-root]");
  const advicePageRoot = createRoot("[data-react-advice-root]");

  function createRoot(selector) {
    const mount = document.querySelector(selector);
    return mount ? window.ReactDOM.createRoot(mount) : null;
  }

  function BulbBrandArtwork() {
    return createElement(
      Fragment,
      null,
      createElement("img", { className: "bulb-shadow", src: "assets/bulb-shadow.svg", alt: "" }),
      createElement("img", { className: "bulb-coin", src: "assets/bulb-coin.svg", alt: "" }),
      createElement("img", { className: "bulb-base", src: "assets/bulb-base.svg", alt: "" }),
      createElement("img", { className: "bulb-sparkle", src: "assets/bulb-sparkle.svg", alt: "" }),
    );
  }

  function WordmarkArtwork() {
    return createElement(
      Fragment,
      null,
      createElement("img", { src: "assets/title-broke.svg", alt: "Broke But Brilliant" }),
      createElement("img", { src: "assets/title-but.svg", alt: "" }),
      createElement("img", { src: "assets/title-brilliant.svg", alt: "" }),
    );
  }

  function BrandArtwork({ variant }) {
    return variant === "wordmark"
      ? createElement(WordmarkArtwork)
      : createElement(BulbBrandArtwork);
  }

  function SavingGoals({ goals }) {
    if (goals.length === 0) {
      return createElement("p", { className: "saving-goal-empty" }, "No saving goals yet.");
    }

    return goals.map((goal) => createElement(
      "article",
      { className: "saving-goal", key: goal.id },
      createElement(
        "div",
        { className: "saving-goal-heading" },
        createElement("h2", null, goal.name),
        createElement("span", null, `${goal.progress}%`),
      ),
      createElement("p", null, goal.amountText),
      createElement(
        "div",
        {
          className: "saving-goal-progress",
          role: "progressbar",
          "aria-label": `${goal.name} progress`,
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": goal.progress,
          "aria-valuetext": `${goal.progress}% complete`,
        },
        createElement("span", { style: { width: `${goal.progress}%` } }),
      ),
    ));
  }

  function BillsList({ bills }) {
    if (bills.length === 0) {
      return createElement(
        "li",
        { className: "bill-row-empty" },
        "No bills yet. Add one to get started.",
      );
    }

    return bills.map((bill) => createElement(
      "li",
      { className: "bills-bill-row", "data-bill-id": bill.id, key: bill.id },
      createElement(
        "span",
        { className: "bill-copy" },
        createElement("strong", { className: "bill-name" }, bill.name),
        createElement("small", { className: "bill-detail" }, bill.detail),
      ),
      createElement("strong", { className: "bill-amount" }, bill.amountText),
      createElement(
        "span",
        { className: "bill-priority-wrap" },
        createElement(
          "select",
          {
            className: "bill-priority-select",
            "data-bill-priority": bill.id,
            "data-priority": bill.priority,
            "aria-label": `${bill.name} priority`,
            defaultValue: bill.priority,
          },
          createElement("option", { value: "high" }, "High"),
          createElement("option", { value: "medium" }, "Medium"),
          createElement("option", { value: "low" }, "Low"),
        ),
        createElement(
          "span",
          { className: "bill-priority-chevron", "aria-hidden": "true" },
          createElement("img", { src: "assets/bills-dropdown-chevron.svg", alt: "" }),
        ),
      ),
      createElement(
        "button",
        {
          className: "bill-paid-toggle",
          type: "button",
          "data-bill-paid": bill.id,
          role: "checkbox",
          "aria-checked": String(bill.paid),
          "aria-label": `${bill.name} paid`,
        },
        bill.paid
          ? createElement("img", { src: "assets/bills-checked-fill.svg", alt: "" })
          : null,
      ),
    ));
  }

  function TransactionRows({ transactions, emptyMessage }) {
    if (transactions.length === 0) {
      return createElement("li", { className: "transaction-empty" }, emptyMessage);
    }

    return transactions.map((transaction) => createElement(
      "li",
      { className: "trail-row", key: transaction.id },
      createElement(
        "span",
        {
          className: "trail-category-icon",
          "data-category": transaction.category,
        },
        createElement("img", { src: transaction.icon, alt: "" }),
      ),
      createElement(
        "span",
        { className: "trail-transaction-copy" },
        createElement("strong", null, transaction.description),
        createElement("small", null, transaction.detail),
      ),
      createElement(
        "strong",
        {
          className: `trail-amount ${transaction.isIncome ? "is-income" : "is-expense"}`,
        },
        transaction.amountText,
      ),
    ));
  }

  function DashboardAdvice({ advice }) {
    if (advice.message) {
      return createElement(
        Fragment,
        null,
        createElement("small", null, "Based on your activity"),
        createElement("strong", null, advice.message),
      );
    }

    const content = [createElement("small", { key: "subtitle" }, "Based on your activity")];
    advice.items.forEach((item, index) => {
      content.push(
        createElement("strong", { className: "advice-category", key: `category-${index}` }, item.category),
        createElement("strong", { key: `message-${index}` }, item.message),
      );
    });

    return createElement(Fragment, null, ...content);
  }

  function AdvicePage({ advice }) {
    return createElement(
      Fragment,
      null,
      createElement("p", { className: "eyebrow" }, "Small moves, brighter money days"),
      createElement("h1", null, "Financial advice"),
      createElement(
        "p",
        { className: "destination-advice-intro" },
        "Ideas based on the income, spending, goals, and bills saved in this browser.",
      ),
      advice.status
        ? createElement("p", { className: "destination-advice-status", role: "status", "aria-live": "polite" }, advice.status)
        : null,
      advice.tips.length > 0
        ? createElement(
          "div",
          { className: "destination-advice-tips" },
          ...advice.tips.map((tip, index) => createElement(
            "article",
            { className: "destination-advice-tip", key: `${tip.title}-${index}` },
            createElement("h2", null, tip.title),
            createElement("p", null, tip.detail),
          )),
        )
        : null,
      createElement(
        "p",
        { className: "destination-advice-disclaimer" },
        "These suggestions are for general guidance and are based only on the information you have recorded.",
      ),
      createElement("a", { className: "destination-back", href: "index.html" }, "Back to dashboard"),
    );
  }

  document.querySelectorAll("[data-react-brand]").forEach((mount) => {
    window.ReactDOM.createRoot(mount).render(
      createElement(BrandArtwork, { variant: mount.dataset.reactBrand }),
    );
  });

  window.BrokeBrilliantReactPages = {
    renderSavingGoals(goals) {
      if (savingGoalsRoot) {
        savingGoalsRoot.render(createElement(SavingGoals, { goals }));
      }
    },
    renderBills(bills) {
      if (billsRoot) {
        billsRoot.render(createElement(BillsList, { bills }));
      }
    },
    renderTransactions(transactions, emptyMessage) {
      if (transactionsRoot) {
        transactionsRoot.render(createElement(TransactionRows, { transactions, emptyMessage }));
      }
    },
    renderDashboardAdvice(advice) {
      if (dashboardAdviceRoot) {
        dashboardAdviceRoot.render(createElement(DashboardAdvice, { advice }));
      }
    },
    renderAdvicePage(advice) {
      if (advicePageRoot) {
        advicePageRoot.render(createElement(AdvicePage, { advice }));
      }
    },
  };
})();
