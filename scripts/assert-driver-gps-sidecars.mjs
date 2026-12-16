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
