import assert from "node:assert/strict";

export async function waitForServer(baseUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("fuel_entry_browser_server_did_not_start");
}

export async function readBrowserRecords(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const read = tx.objectStore("records").getAll();
      let result;
      read.onsuccess = () => { result = read.result; };
      read.onerror = () => reject(read.error);
      tx.oncomplete = () => resolve(result ?? []);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("browser_records_read_aborted"));
    });
    db.close();
    return rows;
  });
}

export async function installFuelGeolocationStub(page) {
  await page.addInitScript(() => {
    // Keep the permission-state signal deterministic in browser acceptance; the
    // production scheduler still uses the real Permissions API on devices.
    const permissions = navigator.permissions;
    const nativeQuery = permissions.query.bind(permissions);
    Object.defineProperty(permissions, "query", {
      configurable: true,
      value: async descriptor => descriptor?.name === "geolocation"
        ? { state: window.__fuel_permission_state ?? (await nativeQuery(descriptor)).state }
        : nativeQuery(descriptor),
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(success, failure) {
          const calls = Number(localStorage.getItem("__fuel_geo_calls") || "0") + 1;
          localStorage.setItem("__fuel_geo_calls", String(calls));
          const mode = window.__fuel_geo_mode || "success";
          if (mode === "permission_denied") {
            failure?.({ code: 1, message: "permission denied", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
            return;
          }
          if (mode === "timeout") {
            failure?.({ code: 3, message: "location timeout", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
            return;
          }
          // Fuel uses one-shot getCurrentPosition; return a deterministic fresh fix.
          success({
            coords: { latitude: 19.076, longitude: 72.8777, accuracy: 8 }, timestamp: Date.now(),
          });
        },
        watchPosition(success) {
          const calls = Number(localStorage.getItem("__fuel_geo_calls") || "0") + 1;
          localStorage.setItem("__fuel_geo_calls", String(calls));
          if (window.__fuel_allow_work_gps) success({
            coords: { latitude: 19.076, longitude: 72.8777, accuracy: 8 }, timestamp: Date.now(),
          });
          return 1;
        },
        clearWatch() {},
      },
    });
  });
}

export async function correctFuelPurchaseThroughUi(page, purchaseId) {
  const card = page.locator(".fuel-entry-panel article").filter({ hasText: "12,346 km" });
  const correctionButton = card.getByRole("button", { name: "Correct amount / price", exact: true });
  await correctionButton.click();
  await card.getByLabel("Corrected value (₹)").fill("900.00");
  await card.getByLabel("Reason for correction").fill("Pump receipt amount verified");
  await card.getByRole("button", { name: "Append correction", exact: true }).click();
  await card.getByRole("status").filter({ hasText: "Correction appended" }).waitFor({ timeout: 15000 });
  await correctionButton.click();
  await card.getByLabel("Field to correct").selectOption("pricePaisePerKg");
  await card.getByLabel("Corrected value (₹)").fill("90.00");
  await card.getByLabel("Reason for correction").fill("Pump unit price verified");
  await card.getByRole("button", { name: "Append correction", exact: true }).click();
  await card.getByRole("status").filter({ hasText: "Correction appended" }).waitFor({ timeout: 15000 });
  const readback = page.locator('[aria-label="Fuel calculation readback"]');
  await readback.getByText(/255000 paise/, { exact: false }).waitFor({ timeout: 15000 });
  await readback.getByText(/172500\/42 paise per km/, { exact: false }).waitFor({ timeout: 15000 });
  const rows = await readBrowserRecords(page);
  const original = rows.find(row => row.id === purchaseId);
  assert.equal(original?.data?.amountPaise, 82500, "original amount must remain immutable");
  assert.equal(original?.data?.pricePaisePerKg, 8250, "original price must remain immutable");
  const corrections = rows.filter(row =>
    row.id.startsWith("historical-correction:") && row.data?.targetRecordId === purchaseId
  );
  assert.equal(corrections.length, 2, "amount and price corrections must each append one immutable record");
  assert.deepEqual(corrections.map(row => [row.data.fieldPath, row.data.afterValue]).sort(),
    [["amountPaise", 90000], ["pricePaisePerKg", 9000]]);
  return rows;
}

export async function assertFuelLocationEvidenceForPurchases(page, purchases) {
  for (const purchase of purchases) {
    await page.waitForFunction(async purchaseId => {
      const request = indexedDB.open("sam-travels-browser");
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const evidence = await new Promise((resolve, reject) => {
        const read = db.transaction("records", "readonly").objectStore("records")
          .get("timeline-enrichment:fuel:" + purchaseId);
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
      db.close();
      return evidence?.data?.captureStatus === "captured" &&
        typeof evidence.data.fixAt === "string" && Number.isFinite(Date.parse(evidence.data.fixAt));
    }, purchase.id, { timeout: 15000 });
    const evidence = (await readBrowserRecords(page)).find(row =>
      row.id === "timeline-enrichment:fuel:" + purchase.id
    );
    assert.equal(evidence.data.capturePolicyVersion, "location-evidence.v1");
    assert.equal(evidence.data.gpsProvider, "device");
    assert.equal(evidence.data.accuracyMeters, 8);
    assert.equal(typeof evidence.data.fixAt, "string");
    assert.equal(typeof purchase.data.occurredAt, "string");
    assert.equal(Object.hasOwn(purchase.data, "locationEvidence"), false);
    const sidecar = (await readBrowserRecords(page)).find(row =>
      row.id === "location-evidence:fuel_entry:fuel:" + purchase.id
    );
    assert.equal(sidecar.data.subjectType, "fuel_entry");
    assert.equal(sidecar.data.subjectId, "fuel:" + purchase.id);
    assert.equal(sidecar.data.status, "verified");
    assert.equal(sidecar.data.policyVersion, "location-evidence.v1");
  }
}


export async function assertFuelGpsFailureRetry(page, panel, purchaseId, vehicleId) {
  await page.waitForFunction(async id => {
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
    const evidence = rows.find(row => row.id === "timeline-enrichment:fuel:" + id);
    return evidence?.data?.captureStatus === "permission_denied" &&
      evidence.data.captureReason === "permission_denied";
  }, purchaseId, { timeout: 10000 });
  const deniedRows = await readBrowserRecords(page);
  const deniedPurchaseRows = deniedRows.filter(row =>
    row.id.startsWith("feature:business-expenses:fuel:") && row.data?.vehicleId === vehicleId
  );
  assert.equal(deniedPurchaseRows.length, 1, "GPS denial must not roll back or duplicate the Fuel purchase");
  const deniedEvidence = deniedRows.find(row => row.id === "timeline-enrichment:fuel:" + purchaseId);
  assert.equal(deniedEvidence.data.captureStatus, "permission_denied");
  const deniedSidecar = deniedRows.find(row =>
    row.id === "location-evidence:fuel_entry:fuel:" + purchaseId
  );
  assert.equal(deniedSidecar.data.status, "failed");
  assert.equal(deniedSidecar.data.reason, "permission_denied");
  assert.equal(Object.hasOwn(deniedEvidence.data, "latitude"), false,
    "permission denial must not invent or retain coordinates");
  // Driver performs no retry action. Grant permission in the browser fixture
  // to model the driver enabling location in OS settings, then wake app recovery.
  assert.equal(await panel.getByRole("button", { name: /Retry GPS capture/i }).count(), 0,
    "Fuel GPS recovery must not expose a manual retry button");
  await page.context().grantPermissions(["geolocation"], { origin: "http://127.0.0.1:4175" });
  await page.waitForFunction(async () => {
    const permission = await navigator.permissions.query({ name: "geolocation" });
    return permission.state === "granted";
  }, { timeout: 5000 });
  const callsBeforeRetry = await page.evaluate(() => Number(localStorage.getItem("__fuel_geo_calls") || "0"));
  await page.evaluate(() => {
    window.__fuel_permission_state = "granted";
    window.__fuel_geo_mode = "success";
    // Wake the production recovery scheduler exactly as foregrounding does.
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(expected => Number(localStorage.getItem("__fuel_geo_calls") || "0") > expected,
    callsBeforeRetry, { timeout: 10000 });
  await page.waitForFunction(async id => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const evidence = await new Promise((resolve, reject) => {
      const read = db.transaction("records", "readonly").objectStore("records")
        .get("timeline-enrichment:fuel:" + id);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return evidence?.data?.captureStatus === "captured" &&
      evidence.data.latitude === 19.076 && evidence.data.longitude === 72.8777 &&
      typeof evidence.data.fixAt === "string" && Number.isFinite(Date.parse(evidence.data.fixAt));
  }, purchaseId, { timeout: 15000 });
  const restoredEvidence = (await readBrowserRecords(page)).find(row =>
    row.id === "timeline-enrichment:fuel:" + purchaseId
  );
  assert.equal(restoredEvidence.data.captureStatus, "captured");
  assert.equal(restoredEvidence.data.captureRetryCount, 1);
  assert.equal(restoredEvidence.data.previousCaptureStatus, "permission_denied");
  const restoredSidecar = (await readBrowserRecords(page)).find(row =>
    row.id === "location-evidence:fuel_entry:fuel:" + purchaseId
  );
  assert.equal(restoredSidecar.data.status, "verified");
  assert.equal(restoredSidecar.data.subjectId, "fuel:" + purchaseId);
  assert.equal(restoredEvidence.data.latitude, 19.076);
  assert.equal(restoredEvidence.data.longitude, 72.8777);
  assert.equal(typeof restoredEvidence.data.fixAt, "string");
  await page.waitForFunction(async id => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const evidence = await new Promise((resolve, reject) => {
      const read = db.transaction("records", "readonly").objectStore("records")
        .get("timeline-enrichment:fuel:" + id);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return evidence?.data?.status === "resolved" && evidence.data.label === "Andheri, Mumbai";
  }, purchaseId, { timeout: 15000 });
}
