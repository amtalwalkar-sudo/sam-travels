async function readEvidence(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const read = db.transaction("records", "readonly").objectStore("records").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return rows.filter(row => row.id.startsWith("location-evidence:driver_event:"));
  });
}

export async function waitForVerifiedDriverGpsEvidence(page, eventIds) {
  // Business events commit before GPS acquisition; wait for the independent
  // sidecar transaction rather than snapshotting a legitimate pending state.
  await page.waitForFunction(async ids => {
    const rows = await (async () => {
      const request = indexedDB.open("sam-travels-browser");
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const result = await new Promise((resolve, reject) => {
        const read = db.transaction("records", "readonly").objectStore("records").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
      db.close();
      return result;
    })();
    const byEvent = new Map(rows.filter(row => row.id.startsWith("location-evidence:driver_event:"))
      .map(row => [row.data.subjectId, row.data]));
    return ids.every(id => byEvent.get(id)?.status === "verified" && Boolean(byEvent.get(id)?.gps));
  }, eventIds, { timeout: 15000 });
  return readEvidence(page);
}

export async function waitForTripActiveWithDiagnostics(page) {
  try {
    await page.getByRole("heading", { name: "Trip Active", exact: true })
      .waitFor({ state: "visible", timeout: 30000 });
  } catch (cause) {
    const snapshot = await page.evaluate(async () => {
      const request = indexedDB.open("sam-travels-browser");
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const read = (store, key) => new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const get = key === undefined ? tx.objectStore(store).getAll() : tx.objectStore(store).get(key);
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      const [state, intents, events, records] = await Promise.all([
        read("driverState", "driver-state"), read("driverIntents"), read("driverEvents"), read("records"),
      ]);
      db.close();
      return {
        message: document.querySelector(".driver-message")?.textContent ?? "",
        state: state?.value ?? null,
        swipe: (() => {
          const control = document.querySelector('input[type="range"]');
          return control ? {
            label: control.getAttribute("aria-label"),
            disabled: control.disabled,
            value: control.value,
            min: control.min,
            max: control.max,
          } : null;
        })(),
        pendingIntents: intents.filter(item => item.status !== "recorded").map(item => ({
          eventType: item.command?.eventType, status: item.status, reason: item.reason,
        })),
        recentEvents: events.slice(-6).map(event => ({
          eventType: event.command?.eventType, revision: event.revision, eventId: event.eventId,
        })),
        recentEvidence: records.filter(row => row.id?.startsWith("location-evidence:driver_event:"))
          .slice(-6).map(row => ({ subjectId: row.data?.subjectId, status: row.data?.status, reason: row.data?.failureReason })),
      };
    });
    throw new Error("trip_active_not_rendered_after_start_ride: " + JSON.stringify(snapshot) +
      "; original=" + (cause instanceof Error ? cause.message : String(cause)));
  }
}
