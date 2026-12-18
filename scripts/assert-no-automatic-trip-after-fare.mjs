/** Assert that saving Fare returns to the ready state without synthesizing a trip event. */
export async function assertNoTripCreatedAfterFareSubmission(page) {
  const events = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return rows;
  });
  const endRideRevision = Math.max(0, ...events
    .filter(event => event.command?.eventType === "end_ride")
    .map(event => Number(event.revision) || 0));
  if (events.some(event => event.command?.eventType === "trip_create" &&
      Number(event.revision) > endRideRevision)) {
    throw new Error("fare_submission_created_trip_without_manual_swipe");
  }
}
