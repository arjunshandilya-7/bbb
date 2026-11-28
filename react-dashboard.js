(() => {
  const mount = document.querySelector("[data-allowance-progress-react-root]");

  if (!mount) {
    return;
  }

  if (!window.React || !window.ReactDOM || typeof window.ReactDOM.createRoot !== "function") {
    console.error("React could not be loaded. The dashboard will use its HTML fallback.");
    return;
  }

  let progressState = {
    remainingText: "Set an allowance",
    percentage: 0,
    ariaValueText: "No allowance set",
  };
  const subscribers = new Set();
  const store = {
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    },
    getSnapshot() {
      return progressState;
    },
    publish(nextState) {
      progressState = nextState;
      subscribers.forEach((subscriber) => subscriber());
    },
  };

  window.BrokeBrilliantReactDashboard = {
    updateAllowanceProgress(nextState) {
      store.publish(nextState);
    },
  };

  const { createElement, useSyncExternalStore } = window.React;

  function useAllowanceProgress() {
    return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  }

  function AllowanceProgressSummary({ remainingText }) {
    return createElement(
      "div",
      { className: "allowance-progress-summary" },
      createElement("span", null, "Remaining"),
      createElement("strong", null, remainingText),
    );
  }

  function AllowanceProgressTrack({ percentage }) {
    return createElement(
      "div",
      { className: "allowance-progress-track", "aria-hidden": "true" },
      createElement("span", { style: { width: `${percentage}%` } }),
    );
  }

  function AllowanceProgress() {
    const state = useAllowanceProgress();

    return createElement(
      "div",
      {
        className: "allowance-progress",
        "data-allowance-progress": "",
        role: "progressbar",
        "aria-label": "Allowance remaining",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(state.percentage),
        "aria-valuetext": state.ariaValueText,
      },
      createElement(AllowanceProgressSummary, { remainingText: state.remainingText }),
      createElement(AllowanceProgressTrack, { percentage: state.percentage }),
    );
  }

  window.ReactDOM.createRoot(mount).render(createElement(AllowanceProgress));
})();
