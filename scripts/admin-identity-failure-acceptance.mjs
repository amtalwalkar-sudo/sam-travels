import assert from "node:assert/strict";

async function readRecords(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const get = tx.objectStore("records").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return rows;
  });
}

async function failNextPut(page, predicate, errorName, restoreName) {
  await page.evaluate(({ predicate, errorName, restoreName }) => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      const matches = predicate === "person"
        ? typeof value?.id === "string" && value.id.startsWith("identity:person:")
        : predicate === "driver-link"
          ? typeof value?.id === "string" && value.id.startsWith("identity:driver-person-link:")
          : predicate === "assignment"
            ? typeof value?.id === "string" && value.id.startsWith("feature:driver-records:assignment:")
            : false;
      if (shouldFail && this.name === "records" && matches) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error(errorName);
      }
      return originalPut.call(this, value, ...args);
    };
    window[restoreName] = () => { IDBObjectStore.prototype.put = originalPut; };
  }, { predicate, errorName, restoreName });
}

async function failNextGet(page, personId, errorName, restoreName) {
  await page.evaluate(({ personId, errorName, restoreName }) => {
    const originalGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key, ...args) {
      if (this.name === "records" && key === "identity:person:" + personId) {
        throw new Error(errorName);
      }
      return originalGet.call(this, key, ...args);
    };
    window[restoreName] = () => { IDBObjectStore.prototype.get = originalGet; };
  }, { personId, errorName, restoreName });
}

export async function exerciseAdminIdentityEnrollmentAndActivationFailure(page, displayName) {
  await page.getByLabel("Person name").fill(displayName);
  await page.getByLabel("Admin role").check();
  await failNextPut(page, "person", "injected_identity_enrollment_failure", "__restoreIdentityEnrollmentPut");
  const enroll = page.getByRole("button", { name: "Enroll person", exact: true });
  await enroll.click();
  await page.getByRole("status").filter({ hasText: "injected_identity_enrollment_failure" }).waitFor({ state: "visible" });
  assert.equal(await enroll.isEnabled(), true, "failed person enrollment must be retryable");
  assert.equal(await page.getByLabel("Person name").inputValue(), displayName,
    "failed person enrollment must retain the entered name");
  assert.equal((await readRecords(page)).filter(row =>
    row.id.startsWith("identity:person:") && row.data?.displayName === displayName).length, 0,
  "failed person enrollment must not leave a person record");
  await page.evaluate(() => window.__restoreIdentityEnrollmentPut?.());
  await enroll.click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  const person = (await readRecords(page)).find(row =>
    row.id.startsWith("identity:person:") && row.data?.displayName === displayName);
  assert.ok(person, "successful enrollment retry must persist the person");

  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: displayName });
  await page.getByLabel("Active role").selectOption("admin");
  await failNextGet(page, person.data.personId, "injected_identity_activation_read_failure", "__restoreIdentityActivationGet");
  const activate = page.getByRole("button", { name: "Activate role", exact: true });
  await activate.click();
  await page.getByRole("status").filter({ hasText: "injected_identity_activation_read_failure" }).waitFor({ state: "visible" });
  assert.equal(await activate.isEnabled(), true, "failed role activation must be retryable");
  await page.evaluate(() => window.__restoreIdentityActivationGet?.());
  await activate.click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor({ state: "visible" });
  return person;
}

export async function exerciseWorkDriverConfigurationFailure(page, driverCard, driverId, driverName, registration) {
  const before = (await readRecords(page)).find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driverId));
  await page.evaluate(async assignmentId => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const store = tx.objectStore("records");
      store.delete("work:selected-driver");
      if (assignmentId) store.delete(assignmentId);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, before?.id ?? null);
  await failNextPut(page, "assignment", "injected_work_driver_assignment_commit_failure", "__restoreWorkDriverAssignmentPut");
  const configure = driverCard.getByRole("button", {
    name: /Configure for Work|Verify operating configuration/,
  });
  await configure.click();
  await page.getByRole("status").filter({ hasText: "injected_work_driver_assignment_commit_failure" }).waitFor({ state: "visible" });
  assert.equal(await configure.isEnabled(), true, "failed Work driver configuration must be retryable");
  const partial = await readRecords(page);
  assert.equal(partial.some(row => row.id === "work:selected-driver" && !row.deletedAt), false,
    "failed Work driver configuration must not select an incompletely configured Driver");
  assert.equal(partial.some(row => row.id.startsWith("feature:driver-records:assignment:") &&
    row.id.endsWith(driverId)), false, "failed assignment write must not leave a partial assignment record");
  await page.evaluate(() => window.__restoreWorkDriverAssignmentPut?.());
  await configure.click();
  await page.getByRole("status").filter({
    hasText: driverName + " is configured with " + registration + " for Work.",
  }).waitFor({ state: "visible" });
  const completed = await readRecords(page);
  const selected = completed.find(row => row.id === "work:selected-driver");
  assert.equal(selected?.data?.driverId, driverId, "configuration retry must persist the Work Driver selection");
  const assignment = completed.find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driverId));
  const current = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.equal(current.length, 1, "configuration retry must leave exactly one current Driver assignment");
  const activeVehicle = completed.find(row =>
    row.id.startsWith("feature:vehicle:") && row.data?.lifecycleState === "active");
  assert.ok(activeVehicle, "the profile must retain its active Vehicle");
  assert.equal(current[0].vehicleId, activeVehicle.id,
    "configuration retry must pair the Driver with the active Vehicle");
}

export async function exerciseDriverIdentityLinkAndActivationFailure(page, displayName, driverId) {
  await page.getByLabel("Person name").fill(displayName);
  await page.getByLabel("Driver role").check();
  await failNextPut(page, "person", "injected_driver_identity_enrollment_failure", "__restoreDriverIdentityEnrollmentPut");
  const enroll = page.getByRole("button", { name: "Enroll person", exact: true });
  await enroll.click();
  await page.getByRole("status").filter({ hasText: "injected_driver_identity_enrollment_failure" }).waitFor({ state: "visible" });
  assert.equal(await enroll.isEnabled(), true, "failed Driver identity enrollment must be retryable");
  assert.equal(await page.getByLabel("Person name").inputValue(), displayName,
    "failed Driver identity enrollment must retain the entered name");
  await page.evaluate(() => window.__restoreDriverIdentityEnrollmentPut?.());
  await enroll.click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  const person = (await readRecords(page)).find(row =>
    row.id.startsWith("identity:person:") && row.data?.displayName === displayName);
  assert.ok(person, "Driver identity enrollment retry must persist the person");

  const link = page.getByLabel("Link " + displayName + " to person");
  await failNextPut(page, "driver-link", "injected_driver_profile_link_failure", "__restoreDriverProfileLinkPut");
  await link.selectOption({ label: displayName });
  await page.getByRole("status").filter({ hasText: "injected_driver_profile_link_failure" }).waitFor({ state: "visible" });
  assert.equal(await link.inputValue(), "", "failed Driver profile link must not render as saved");
  assert.equal((await readRecords(page)).some(row =>
    row.id === "identity:driver-person-link:" + driverId && !row.deletedAt), false,
  "failed Driver profile link must not leave a persisted link");
  await page.evaluate(() => window.__restoreDriverProfileLinkPut?.());
  await link.selectOption({ label: displayName });
  await page.getByRole("status").filter({ hasText: "Driver profile link saved." }).waitFor({ state: "visible" });

  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: displayName });
  await page.getByLabel("Active role").selectOption("driver");
  await failNextGet(page, person.data.personId, "injected_driver_role_activation_read_failure", "__restoreDriverRoleActivationGet");
  const activate = page.getByRole("button", { name: "Activate role", exact: true });
  await activate.click();
  await page.getByRole("status").filter({ hasText: "injected_driver_role_activation_read_failure" }).waitFor({ state: "visible" });
  assert.equal(await activate.isEnabled(), true, "failed Driver role activation must be retryable");
  await page.evaluate(() => window.__restoreDriverRoleActivationGet?.());
  await activate.click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor({ state: "visible" });
}


/** A failed automatic assignment must leave no partial Work selection and remain retryable. */
export async function exerciseAutomaticWorkDriverSetupFailure(page, driverId, vehicleId) {
  const assignmentId = "feature:driver-records:assignment:" + driverId;
  await page.evaluate(async ({ assignmentId }) => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      tx.objectStore("records").delete("work:selected-driver");
      tx.objectStore("records").delete(assignmentId);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, { assignmentId });

  await failNextPut(page, "assignment", "injected_automatic_assignment_failure", "__restoreAutomaticAssignmentPut");
  const failure = await page.evaluate(() => new Promise(resolve => {
    window.dispatchEvent(new CustomEvent("work-operating-configuration-updated", {
      detail: { complete: error => resolve(error ? String(error) : "") },
    }));
  }));
  assert.match(failure, /injected_automatic_assignment_failure/,
    "the automatic setup attempt must surface the injected assignment failure");

  assert.equal(await page.getByRole("button", { name: "Retry automatic Work setup", exact: true }).count(), 0,
    "single-operator setup must recover automatically and must not expose a manual retry action");
  const partial = await readRecords(page);
  assert.equal(partial.some(row => row.id === "work:selected-driver" && !row.deletedAt), false,
    "failed automatic assignment must not leave a selected Work Driver");
  assert.equal(partial.some(row => row.id === assignmentId && !row.deletedAt), false,
    "failed automatic assignment must not leave a partial assignment record");

  await page.evaluate(() => window.__restoreAutomaticAssignmentPut?.());
  const retryFailure = await page.evaluate(() => new Promise(resolve => {
    window.dispatchEvent(new CustomEvent("work-operating-configuration-updated", {
      detail: { complete: error => resolve(error ? String(error) : "") },
    }));
  }));
  assert.equal(retryFailure, "", "the automatic setup retry must complete without a manual UI action");
  await page.waitForFunction(async ({ driverId, vehicleId }) => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const get = tx.objectStore("records").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    const selected = rows.find(row => row.id === "work:selected-driver" && !row.deletedAt);
    const assignment = rows.find(row => row.id === "feature:driver-records:assignment:" + driverId && !row.deletedAt);
    const current = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
    return selected?.data?.driverId === driverId && current.length === 1 && current[0].vehicleId === vehicleId;
  }, { driverId, vehicleId }, { timeout: 15000 });
  const recovered = await readRecords(page);
  const selected = recovered.find(row => row.id === "work:selected-driver" && !row.deletedAt);
  const assignment = recovered.find(row => row.id === assignmentId && !row.deletedAt);
  const current = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.equal(selected?.data?.driverId, driverId, "automatic retry must persist the sole Work Driver selection");
  assert.equal(current.length, 1, "automatic retry must persist exactly one active assignment");
  assert.equal(current[0].vehicleId, vehicleId, "automatic retry must restore the sole Driver–Vehicle pair");
}
