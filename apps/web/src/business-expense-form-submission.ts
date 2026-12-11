import type { FormSubmissionCommand } from "../../../packages/application/src/form-submission-port";
import type { AdminPresentationServices } from "../../../packages/application/src/admin-presentation-services";
import type { RecordEnvelope, GpsFix } from "../../../packages/core/src/types";
import {
  FUEL_ENTRY_FORM_V1,
  PLATFORM_FEE_FORM_V1,
  MISC_BUSINESS_EXPENSE_FORM_V1,
  TRAFFIC_CHALLAN_FORM_V1,
} from "../../../packages/application/src";
import { fuelBusinessDateFromInstant } from "../../../packages/features/business-expenses";
import { driverRecordId } from "../../../packages/domain/src/driver-record-identity";
import { validateLocationEvidence } from "../../../packages/domain/src/location-evidence";
import { FUEL_LOCATION_CAPTURE_POLICY_V1, type TimelineEnrichmentQueue } from "../../../packages/features/timeline";
import { captureNativeFuelLocation, isNativeTimelineEnrichmentPlatform } from "./timeline-enrichment-native";

function positiveRupeesToPaise(value: unknown, code: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Error(code);
  const decimal = String(value);
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(decimal)) throw new Error(code);
  const [whole, fraction = ""] = decimal.split(".");
  const paise = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(code);
  return Number(paise);
}
function positiveInteger(value: unknown, code: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error(code);
  return value;
}
function requiredString(value: unknown, code: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(code);
  return value.trim();
}
function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function optionalDriverRecordId(value: unknown): string | undefined {
  const id = optionalString(value);
  if (!id) return undefined;
  return id.startsWith("feature:driver-records:driver:") ? id : driverRecordId(id);
}


type FuelLocationCaptureOutcome =
  | Readonly<{ status: "captured"; latitude: number; longitude: number; accuracyMeters: number; fixAt: string; gpsProvider: "device" }>
  | Readonly<{ status: "permission_denied" | "timeout" | "unavailable"; reason: string }>;

/** Starts only when Submit is pressed. Its promise is deliberately never awaited by submission. */
export function beginFuelLocationCapture(geolocation: Geolocation | undefined =
  typeof navigator === "undefined" ? undefined : navigator.geolocation,
  transitionAt = new Date().toISOString()): Readonly<{
  promise: Promise<FuelLocationCaptureOutcome>;
  completedAt(): number | undefined;
}> {
  let completedAt: number | undefined;
  const promise = new Promise<FuelLocationCaptureOutcome>(resolve => {
    let finished = false;
    let deadline: ReturnType<typeof globalThis.setTimeout> | undefined;
    const finish = (outcome: FuelLocationCaptureOutcome) => {
      if (finished) return;
      finished = true;
      if (deadline !== undefined) globalThis.clearTimeout(deadline);
      completedAt = Date.now();
      resolve(outcome);
    };
    // Android WebView may never deliver its geolocation error callback after a
    // permission/process transition. Keep the purchase non-blocking and close
    // the durable capture placeholder independently of the provider callback.
    deadline = globalThis.setTimeout(
      () => finish({ status: "timeout", reason: "location_timeout" }),
      7_000,
    );
    if (!geolocation) {
      finish({ status: "unavailable", reason: "geolocation_unsupported" });
      return;
    }
    try {
      geolocation.getCurrentPosition(position => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const accuracyMeters = position.coords.accuracy;
        const capturedAt = new Date(position.timestamp);
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
            !Number.isFinite(accuracyMeters) || accuracyMeters <= 0 || accuracyMeters > FUEL_LOCATION_CAPTURE_POLICY_V1.maxAccuracyMeters ||
            !Number.isFinite(capturedAt.getTime())) {
          finish({ status: "unavailable", reason: "invalid_device_fix" });
          return;
        }
        // maximumAge: 0 requests a fresh fix; also validate the provider's
        // timestamp so a stale cached callback is never presented as capture.
        const fix: GpsFix = {
          latitude, longitude, horizontalAccuracyM: accuracyMeters,
          fixAt: capturedAt.toISOString(), provider: "device",
        };
        const validation = validateLocationEvidence(fix, transitionAt, Date.now(), "fuel_entry");
        if (!validation.accepted) {
          finish({ status: "unavailable", reason: validation.reason });
          return;
        }
        finish({ status: "captured", latitude, longitude, accuracyMeters,
          fixAt: capturedAt.toISOString(), gpsProvider: "device" });
      }, error => {
        finish({
          status: error.code === error.PERMISSION_DENIED ? "permission_denied" :
            error.code === error.TIMEOUT ? "timeout" : "unavailable",
          reason: error.code === error.PERMISSION_DENIED ? "permission_denied" :
            error.code === error.TIMEOUT ? "timeout" : "position_unavailable",
        });
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 6000 });
    } catch {
      finish({ status: "unavailable", reason: "position_request_failed" });
    }
  });
  return Object.freeze({ promise, completedAt: () => completedAt });
}

/** Retry GPS evidence for an already-saved purchase; this path never submits a Fuel form. */
export async function retryFuelLocationCaptureForPurchase(
  purchaseId: string,
  locationEnrichment: TimelineEnrichmentQueue,
  transitionAt = new Date().toISOString(),
  geolocation: Geolocation | undefined = typeof navigator === "undefined" ? undefined : navigator.geolocation,
  nativePlatform = isNativeTimelineEnrichmentPlatform(),
): Promise<boolean> {
  const eventId = "fuel:" + purchaseId;
  if (!await locationEnrichment.prepareFuelLocationCaptureRetry(eventId)) return false;
  if (nativePlatform) {
    await captureNativeFuelLocation(eventId);
    return true;
  }
  const capture = beginFuelLocationCapture(geolocation, transitionAt);
  const outcome = await capture.promise;
  await locationEnrichment.recordFuelLocationCapture({ eventId, outcome, captureTiming: "late" });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
  }
  return true;
}

/** Automatically retries failed Fuel GPS evidence without exposing a driver action. */
export function startAutomaticFuelLocationRetries(
  service: AdminPresentationServices["businessExpenses"],
  locationEnrichment: TimelineEnrichmentQueue,
): () => void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return () => undefined;
  let running = false;
  let rerunRequested = false;
  const attempt = async () => {
    const nativeCapture = isNativeTimelineEnrichmentPlatform();
    if (!navigator.geolocation && !nativeCapture) return;
    if (running) {
      // A permission/foreground wake-up can arrive while a startup pass is
      // listing purchases. Preserve that signal instead of dropping it.
      rerunRequested = true;
      return;
    }
    running = true;
    try {
      let permissionState: PermissionState | "unknown" = "unknown";
      if (navigator.permissions) {
        try {
          const permission = await navigator.permissions.query({ name: "geolocation" } as PermissionDescriptor);
          permissionState = permission.state;
        } catch { /* Some Android WebViews do not implement geolocation permission queries. */ }
      }
      // Never cause a permission prompt from background recovery. A denied
      // permission is retried only after the driver changes it in OS/browser settings.
      if (!nativeCapture && (permissionState === "denied" || permissionState === "prompt")) return;
      // Reconcile purchases that committed just before the WebView/process stopped.
      // Native pending tasks remain owned by WorkManager; browser-only callbacks
      // are marked interrupted and may retry only inside the original 30s window.
      await locationEnrichment.recoverInterruptedFuelLocationCaptures(nativeCapture).catch(() => 0);
      const purchases = await service.listFuelPurchases();
      for (const purchase of purchases) {
        const eventId = "fuel:" + purchase.id;
        const status = await locationEnrichment.fuelLocationCaptureStatus(eventId);
        if (nativeCapture && status === "pending") {
          // Re-enqueue with KEEP after bootstrap, including a crash between
          // writing the durable placeholder and scheduling the WorkManager job.
          await captureNativeFuelLocation(eventId);
          continue;
        }
        if (!nativeCapture && status === "permission_denied" && permissionState !== "granted") continue;
        if (status === "permission_denied" || status === "timeout" || status === "unavailable") {
          await retryFuelLocationCaptureForPurchase(purchase.id, locationEnrichment, purchase.data.occurredAt);
        }
      }
    } catch {
      // Recovery is best-effort and must never affect Fuel entry or driver workflow.
    } finally {
      running = false;
      if (rerunRequested) {
        rerunRequested = false;
        queueMicrotask(() => { void attempt(); });
      }
    }
  };
  const wake = () => { void attempt(); };
  const resume = () => { if (document.visibilityState === "visible") wake(); };
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("device-readiness-updated", wake);
  void attempt();
  return () => {
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
    window.removeEventListener("pageshow", wake);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("device-readiness-updated", wake);
  };
}

export function getFuelLocationCaptureStatusForPurchase(
  purchaseId: string,
  locationEnrichment: TimelineEnrichmentQueue,
): Promise<"pending" | "captured" | "permission_denied" | "timeout" | "unavailable" | "missing"> {
  return locationEnrichment.fuelLocationCaptureStatus("fuel:" + purchaseId);
}

/** Creates a feature-owned form adapter with explicit application dependencies. */
export function createBusinessExpenseFormSubmissionHandler(
  service: AdminPresentationServices["businessExpenses"],
  source: RecordEnvelope<unknown>["source"],
  locationEnrichment?: TimelineEnrichmentQueue,
): (command: FormSubmissionCommand) => Promise<unknown | undefined> {
  return async (command: FormSubmissionCommand): Promise<unknown | undefined> => {
    const values = command.values;

  if (command.formId === FUEL_ENTRY_FORM_V1.id) {
    if (command.action !== "submit") throw new Error("fuel_entry_requires_submit");
    const occurredAt = command.submittedAt;
    const created = await service.createFuelPurchase({
      uuid: command.instanceId, source,
      operation: { operationId: command.operationId, payloadFingerprint: command.payloadFingerprint },
      now: command.submittedAt,
      data: {
        vehicleId: requiredString(values.vehicleId, "fuel_vehicle_required"),
        odometerKm: positiveInteger(values.odometerKm, "fuel_odometer_invalid"),
        pricePaisePerKg: positiveRupeesToPaise(values.priceRupeesPerKg, "fuel_price_invalid"),
        amountPaise: positiveRupeesToPaise(values.amountRupees, "fuel_amount_invalid"),
        partialRefill: values.partialRefill === true,
        occurredAt,
        businessDate: fuelBusinessDateFromInstant(occurredAt),
      },
    });
    if (locationEnrichment) {
      // The purchase is committed first. GPS acquisition is then delegated to
      // native WorkManager or the foreground PWA without delaying the form.
      const eventId = "fuel:" + created.id;
      try { await locationEnrichment.beginFuelLocationCapture(eventId); }
      catch { return created; } // Purchase is authoritative; location recovery is best-effort.
      if (isNativeTimelineEnrichmentPlatform()) {
        void captureNativeFuelLocation(eventId).catch(async () => {
          const outcome = await beginFuelLocationCapture(
            typeof navigator === "undefined" ? undefined : navigator.geolocation,
            occurredAt,
          ).promise;
          await locationEnrichment.recordFuelLocationCapture({ eventId, outcome, captureTiming: "late" });
          if (typeof window !== "undefined") window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
        }).catch(() => undefined);
      } else {
        const outcome = beginFuelLocationCapture(
          typeof navigator === "undefined" ? undefined : navigator.geolocation,
          occurredAt,
        ).promise;
        void outcome.then(value => locationEnrichment.recordFuelLocationCapture({
          eventId, outcome: value, captureTiming: "late",
        })).then(() => {
          if (typeof window !== "undefined") window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
        }).catch(() => undefined);
      }
    }
    return created;
  }

  if (![PLATFORM_FEE_FORM_V1.id, MISC_BUSINESS_EXPENSE_FORM_V1.id, TRAFFIC_CHALLAN_FORM_V1.id].includes(command.formId as never)) {
    return undefined;
  }
  if (command.action !== "save") throw new Error("business_expense_admin_form_requires_save");
  const businessDate = requiredString(values.businessDate, "business_expense_date_required");
  const amountPaise = positiveRupeesToPaise(values.amountRupees, "business_expense_amount_invalid");

  if (command.formId === PLATFORM_FEE_FORM_V1.id) {
    return service.createExpenseEntry({
      uuid: command.instanceId, source,
      operation: { operationId: command.operationId, payloadFingerprint: command.payloadFingerprint },
      now: command.submittedAt,
      data: {
        sourceKind: "platform_fee", businessDate, amountPaise, currencyCode: "INR", effect: "charge",
        vehicleId: requiredString(values.vehicleId, "platform_fee_vehicle_required"),
        reference: requiredString(values.reference, "platform_fee_source_reference_required"),
        ...(optionalString(values.description) ? { description: optionalString(values.description) } : {}),
      },
    });
  }
  if (command.formId === MISC_BUSINESS_EXPENSE_FORM_V1.id) {
    const category = requiredString(values.category, "miscellaneous_expense_category_required");
    const tripTreatment = optionalString(values.tripExpenseTreatment);
    const hasTripLink = !!optionalString(values.tripFinancialSourceId) || !!optionalString(values.tripFinancialComponent);
    const tollOrParking = /\b(tolls?|parking)\b/i.test(category);
    const driverId = optionalDriverRecordId(values.driverId);
    if (tollOrParking && tripTreatment !== "standalone" && tripTreatment !== "already-in-trip-closeout") {
      throw new Error("business_expense_toll_parking_treatment_required");
    }
    if (tripTreatment === "already-in-trip-closeout" &&
        (!optionalString(values.tripFinancialSourceId) || !optionalString(values.tripFinancialComponent))) {
      throw new Error("business_expense_trip_financial_source_required");
    }
    if (tripTreatment === "standalone" && hasTripLink) {
      throw new Error("business_expense_standalone_must_not_link_trip_source");
    }
    if (tripTreatment && !["standalone", "already-in-trip-closeout"].includes(tripTreatment)) {
      throw new Error("business_expense_toll_parking_treatment_invalid");
    }
    if (tripTreatment === "already-in-trip-closeout" && !tollOrParking) {
      throw new Error("business_expense_trip_link_requires_toll_or_parking");
    }
    return service.createExpenseEntry({
      uuid: command.instanceId, source,
      operation: { operationId: command.operationId, payloadFingerprint: command.payloadFingerprint },
      now: command.submittedAt,
      data: {
        sourceKind: "miscellaneous", businessDate, amountPaise, currencyCode: "INR", effect: "charge",
        category,
        ...(tollOrParking
          ? { tripExpenseTreatment: tripTreatment as "standalone" | "already-in-trip-closeout" }
          : {}),
        ...(optionalString(values.vehicleId) ? { vehicleId: optionalString(values.vehicleId) } : {}),
        ...(driverId ? { driverId } : {}),
        ...(optionalString(values.description) ? { description: optionalString(values.description) } : {}),
        ...(optionalString(values.reference) ? { reference: optionalString(values.reference) } : {}),
        ...(tripTreatment === "already-in-trip-closeout"
          ? {
              tripFinancialSourceId: requiredString(values.tripFinancialSourceId,
                "business_expense_trip_financial_source_required"),
              tripFinancialComponent: requiredString(values.tripFinancialComponent,
                "business_expense_trip_financial_component_required") as "toll" | "parking" | "combined",
            }
          : {}),
      },
    });
  }
  const paymentStatus = values.paymentStatus;
  if (paymentStatus !== "unpaid" && paymentStatus !== "paid") throw new Error("traffic_challan_payment_status_required");
  const driverId = optionalDriverRecordId(values.driverId);
  return service.createExpenseEntry({
    uuid: command.instanceId, source,
    operation: { operationId: command.operationId, payloadFingerprint: command.payloadFingerprint },
    now: command.submittedAt,
    data: {
      sourceKind: "traffic_challan", businessDate, amountPaise, currencyCode: "INR", effect: "charge",
      vehicleId: requiredString(values.vehicleId, "traffic_challan_vehicle_required"),
      paymentStatus,
      description: requiredString(values.description, "traffic_challan_reason_required"),
      ...(driverId ? { driverId } : {}),
      ...(optionalString(values.reference) ? { reference: optionalString(values.reference) } : {}),
    },
  });
  };
}
