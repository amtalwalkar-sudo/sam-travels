export async function installWorkflowBrowserHooks(page) {
  await page.addInitScript(() => {
    const NativeDate = Date;
    let controlledNow = NativeDate.now();
    class WorkflowDate extends NativeDate {
      constructor(...args) {
        if (args.length === 0) super(controlledNow);
        else super(...args);
      }
      static now() { return controlledNow; }
    }
    window.Date = WorkflowDate;
    window.__workflowSetNow = value => {
      const next = typeof value === "number" ? value : NativeDate.parse(value);
      if (!Number.isFinite(next)) throw new Error("invalid_workflow_test_clock");
      controlledNow = next;
    };

    let pendingGeoSuccess;
    window.__workflowGeoSetMode = mode => { window.__workflowGeoMode = mode; };
    window.__workflowGeoPending = () => typeof pendingGeoSuccess === "function";
    window.__workflowGeoResolve = () => {
      if (!pendingGeoSuccess) throw new Error("no_pending_workflow_geo_fix");
      const resolve = pendingGeoSuccess;
      pendingGeoSuccess = undefined;
      resolve();
    };
    window.__workflowGeoMode = "success";
    const nextPosition = calls => ({
      coords: { latitude: 19.076 + calls * 0.0001, longitude: 72.8777, accuracy: 8 },
      // Geolocation timestamps represent the fix time, not a future callback/order marker.
      // Keep each synthetic fix at or just before the controlled browser clock so
      // the production future-timestamp guard remains meaningful.
      timestamp: Date.now() - calls,
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(success) {
          const calls = Number(localStorage.getItem("__workflow_geo_calls") || "0") + 1;
          localStorage.setItem("__workflow_geo_calls", String(calls));
          queueMicrotask(() => success(nextPosition(calls)));
        },
        watchPosition(success, failure) {
          const calls = Number(localStorage.getItem("__workflow_geo_calls") || "0") + 1;
          localStorage.setItem("__workflow_geo_calls", String(calls));
          const mode = window.__workflowGeoMode;
          if (mode === "pending") {
            pendingGeoSuccess = () => success(nextPosition(calls));
          } else if (mode === "denied") {
            // Browser geolocation callbacks are asynchronous. Preserve that
            // contract so watchPosition has returned its ID before cleanup.
            queueMicrotask(() => failure?.({ code: 1 }));
          } else {
            queueMicrotask(() => success(nextPosition(calls)));
          }
          return calls;
        },
        clearWatch() {},
      },
    });
  });
}
