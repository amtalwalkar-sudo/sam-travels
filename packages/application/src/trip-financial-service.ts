import type { AtomicRecordBatchRepository, RecordRepository } from "../../core/src/repositories";
import { assertTripFinancialContinuationV1, createTripFinancialContinuationV1, tripFinancialContinuationId, type TripFinancialContinuationV1 } from "../../domain/src/trip-financial-continuation";
import type { RecordAuthorV1, RecordEnvelope } from "../../core/src/types";
import { validateCancellationFeeSubmission, validateCompletedTripFinancialSubmission } from "./driver-form-definitions";

/** Canonical rupee-input conversion used by every browser financial form. */
export function parseTripFinancialRupeesToPaise(value: string): number | null {
  if (value === "" || !/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const [rupees, fraction = ""] = value.split(".");
  const amount = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

export type CancellationFeeObligation = Readonly<{
  schemaVersion: 1;
  tripId: string;
  kind: "cancellation_fee";
  status: "pending" | "submitted";
  cancellationEventId: string;
  createdAt: string;
  tripContext?: Readonly<{schemaVersion:1;shiftId:string;driverId:string;assignmentId:string;vehicleId:string;operationalDate:string}>;
  feePaise?: number;
  operationId?: string;
  submittedAt?: string;
}>;

export const TRIP_FINANCIAL_OBLIGATION_PREFIX = "work:trip-financial-obligation:";

export type TripFinancialCorrectionReferenceV1 = Readonly<{ sourceId: string; revision: number; chainRevision: number }>;
export type TripFinancialCorrectionReaderV1 = Readonly<{
  project(record: RecordEnvelope<CancellationFeeObligation | CompletedTripFinancialObligation>): Promise<Readonly<{
    data: CancellationFeeObligation | CompletedTripFinancialObligation;
    correctionChainRevision: number;
    correctionRefs: readonly TripFinancialCorrectionReferenceV1[];
  }>>;
}>;
export type SubmittedTripFinancialRecordV1 = RecordEnvelope<CancellationFeeObligation | CompletedTripFinancialObligation> & Readonly<{
  correctionChainRevision?: number;
  correctionRefs?: readonly TripFinancialCorrectionReferenceV1[];
}>;

export function cancellationFeeObligationId(tripId: string): string {
  return TRIP_FINANCIAL_OBLIGATION_PREFIX + tripId;
}

/** Application-owned, idempotent closeout over the shared authoritative record repository. */
export class TripFinancialService {
  constructor(
    private readonly records: RecordRepository & AtomicRecordBatchRepository,
    private readonly source: RecordEnvelope<unknown>["source"],
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly currentAuthor?: (tripId: string) => Promise<RecordAuthorV1>,
    private readonly correctionReader?: TripFinancialCorrectionReaderV1,
  ) {}

  async pendingCancellationFees(): Promise<readonly RecordEnvelope<CancellationFeeObligation>[]> {
    const rows = await this.records.list<CancellationFeeObligation>();
    return rows.filter(row =>
      row.id.startsWith(TRIP_FINANCIAL_OBLIGATION_PREFIX) &&
      !row.deletedAt &&
      row.data.schemaVersion === 1 &&
      row.data.kind === "cancellation_fee" &&
      row.data.status === "pending"
    );
  }

  /** Stable source read model for breakeven and reporting consumers.
   * Returns only submitted source events; callers must treat missing tripContext
   * as unresolved legacy attribution rather than infer the currently selected vehicle.
   */
  async submittedTripFinancialRecords(): Promise<readonly SubmittedTripFinancialRecordV1[]> {
    const rows = await this.records.list<CancellationFeeObligation | CompletedTripFinancialObligation>();
    const submitted = rows.filter(row =>
      row.id.startsWith(TRIP_FINANCIAL_OBLIGATION_PREFIX) &&
      !row.deletedAt &&
      row.data.schemaVersion === 1 &&
      row.data.status === "submitted" &&
      (row.data.kind === "cancellation_fee" || row.data.kind === "completed_ride_financials")
    ).sort((left, right) =>
      left.data.createdAt.localeCompare(right.data.createdAt) || left.id.localeCompare(right.id)
    );
    if (!this.correctionReader) return submitted;
    return Promise.all(submitted.map(async row => {
      const projection = await this.correctionReader!.project(row);
      return {
        ...row,
        data: projection.data,
        correctionChainRevision: projection.correctionChainRevision,
        correctionRefs: projection.correctionRefs,
      };
    }));
  }

  async submitCancellationFee(tripId: string, feePaise: number, operationId: string): Promise<RecordEnvelope<CancellationFeeObligation>> {
    const values = { tripId, cancellationFeePaise: feePaise };
    const issues = validateCancellationFeeSubmission(values);
    if (issues.length) throw new Error(issues[0]);
    if (typeof operationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) {
      throw new Error("form_operation_identity_invalid");
    }

    const id = cancellationFeeObligationId(tripId);
    const current = await this.records.get<CancellationFeeObligation>(id);
    if (!current || current.deletedAt || current.data.schemaVersion !== 1 ||
        current.data.tripId !== tripId || current.data.kind !== "cancellation_fee") {
      throw new Error("cancellation_fee_obligation_missing");
    }
    if (current.data.status === "submitted") {
      if (current.data.operationId === operationId && current.data.feePaise === feePaise) {
        const continuation = await this.records.get<TripFinancialContinuationV1>(tripFinancialContinuationId(tripId));
        if (!continuation) throw new Error("trip_financial_continuation_missing");
        assertTripFinancialContinuationV1(continuation.data);
        if (continuation.data.sourceKind !== "cancellation_fee" ||
            continuation.data.sourceEventId !== current.data.cancellationEventId) {
          throw new Error("trip_financial_continuation_source_invalid");
        }
        return current;
      }
      throw new Error("cancellation_fee_already_submitted");
    }
    if (current.data.status !== "pending") throw new Error("cancellation_fee_obligation_invalid");

    const submittedAt = this.now();
    const actor = this.currentAuthor ? await this.currentAuthor(tripId) : undefined;
    if (this.currentAuthor && !actor) throw new Error("business_actor_not_active");
    const next: RecordEnvelope<CancellationFeeObligation> = {
      ...current,
      revision: current.revision + 1,
      updatedAt: submittedAt,
      source: this.source,
      ...(current.createdBy ? {} : actor ? { createdBy: actor } : {}),
      ...(actor ? { updatedBy: actor } : {}),
      data: {
        ...current.data,
        status: "submitted",
        feePaise,
        operationId,
        submittedAt,
      },
    };
    const continuationId = tripFinancialContinuationId(tripId);
    const continuationData = createTripFinancialContinuationV1({
      tripId, sourceKind: "cancellation_fee", sourceEventId: current.data.cancellationEventId, now: submittedAt,
    });
    const continuation: RecordEnvelope<TripFinancialContinuationV1> = {
      id: continuationId, schemaVersion: 1, createdAt: submittedAt, updatedAt: submittedAt,
      source: this.source, revision: 1, data: continuationData,
    };
    if (!await this.records.compareAndSetMany([
      { id, expectedRevision: current.revision, next },
      { id: continuationId, expectedRevision: null, next: continuation },
    ])) {
      const [latest, savedContinuation] = await Promise.all([
        this.records.get<CancellationFeeObligation>(id),
        this.records.get<TripFinancialContinuationV1>(continuationId),
      ]);
      if (latest?.data.status === "submitted" && latest.data.operationId === operationId && latest.data.feePaise === feePaise) {
        if (!savedContinuation) throw new Error("trip_financial_continuation_missing");
        assertTripFinancialContinuationV1(savedContinuation.data);
        if (savedContinuation.data.sourceKind === "cancellation_fee" &&
            savedContinuation.data.sourceEventId === current.data.cancellationEventId) return latest;
        throw new Error("trip_financial_continuation_source_invalid");
      }
      throw new Error("cancellation_fee_revision_conflict");
    }
    return next;
  }
}


export type CompletedTripFinancialObligation = Readonly<{
  schemaVersion: 1; tripId: string; kind: "completed_ride_financials"; status: "pending" | "submitted";
  endRideEventId: string; createdAt: string;
  tripContext?: Readonly<{schemaVersion:1;shiftId:string;driverId:string;assignmentId:string;vehicleId:string;operationalDate:string}>;
  farePaise?: number; tollPaise?: number;
  tollPayer?: "driver" | "customer"; parkingPaise?: number; parkingPayer?: "driver" | "customer";
  operationId?: string; submittedAt?: string;
}>;
export type CompletedTripFinancialValues = Readonly<{
  farePaise: number; tollPaise?: number; tollPayer?: "driver" | "customer";
  parkingPaise?: number; parkingPayer?: "driver" | "customer";
}>;
export function calculateTripFinancialSummary(values: CompletedTripFinancialValues) {
  const customerCharge = values.farePaise + (values.tollPayer === "customer" ? values.tollPaise ?? 0 : 0) +
    (values.parkingPayer === "customer" ? values.parkingPaise ?? 0 : 0);
  const driverExpenses = (values.tollPayer === "driver" ? values.tollPaise ?? 0 : 0) +
    (values.parkingPayer === "driver" ? values.parkingPaise ?? 0 : 0);
  return Object.freeze({ customerChargePaise: customerCharge, driverExpensesPaise: driverExpenses,
    netTripEarningsBeforeFuelPaise: values.farePaise - driverExpenses });
}
export async function submitCompletedTripFinancials(
  records: AtomicRecordBatchRepository, source: RecordEnvelope<unknown>["source"], tripId: string,
  values: CompletedTripFinancialValues, operationId: string, now: () => string = () => new Date().toISOString(),
  actor?: RecordAuthorV1,
): Promise<RecordEnvelope<CompletedTripFinancialObligation>> {
  const issues = validateCompletedTripFinancialSubmission({ tripId, ...values });
  if (issues.length) throw new Error(issues[0]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) throw new Error("form_operation_identity_invalid");
  const id = cancellationFeeObligationId(tripId);
  const current = await records.get<CompletedTripFinancialObligation>(id);
  if (!current || current.deletedAt || current.data.schemaVersion !== 1 || current.data.tripId !== tripId ||
      current.data.kind !== "completed_ride_financials") throw new Error("completed_trip_financial_obligation_missing");
  const sameValues = current.data.farePaise === values.farePaise && current.data.tollPaise === values.tollPaise &&
    current.data.tollPayer === values.tollPayer && current.data.parkingPaise === values.parkingPaise &&
    current.data.parkingPayer === values.parkingPayer;
  if (current.data.status === "submitted") {
    if (current.data.operationId === operationId && sameValues) {
      const continuation = await records.get<TripFinancialContinuationV1>(tripFinancialContinuationId(tripId));
      if (!continuation) throw new Error("trip_financial_continuation_missing");
      assertTripFinancialContinuationV1(continuation.data);
      if (continuation.data.sourceKind !== "completed_ride_financials" ||
          continuation.data.sourceEventId !== current.data.endRideEventId) {
        throw new Error("trip_financial_continuation_source_invalid");
      }
      return current;
    }
    throw new Error("completed_trip_financials_already_submitted");
  }
  if (current.data.status !== "pending") throw new Error("completed_trip_financial_obligation_invalid");
  const submittedAt = now();
  const next: RecordEnvelope<CompletedTripFinancialObligation> = {
    ...current, revision: current.revision + 1, updatedAt: submittedAt, source,
    ...(current.createdBy ? {} : actor ? { createdBy: actor } : {}),
    ...(actor ? { updatedBy: actor } : {}),
    data: { ...current.data, ...values, status: "submitted", operationId, submittedAt },
  };
  const continuationId = tripFinancialContinuationId(tripId);
  const continuationData = createTripFinancialContinuationV1({
    tripId, sourceKind: "completed_ride_financials", sourceEventId: current.data.endRideEventId, now: submittedAt,
  });
  const continuation: RecordEnvelope<TripFinancialContinuationV1> = {
    id: continuationId, schemaVersion: 1, createdAt: submittedAt, updatedAt: submittedAt,
    source, revision: 1, data: continuationData,
  };
  if (!await records.compareAndSetMany([
    { id, expectedRevision: current.revision, next },
    { id: continuationId, expectedRevision: null, next: continuation },
  ])) {
    const [latest, savedContinuation] = await Promise.all([
      records.get<CompletedTripFinancialObligation>(id),
      records.get<TripFinancialContinuationV1>(continuationId),
    ]);
    const latestMatchesValues = latest?.data.farePaise === values.farePaise &&
      latest.data.tollPaise === values.tollPaise && latest.data.tollPayer === values.tollPayer &&
      latest.data.parkingPaise === values.parkingPaise && latest.data.parkingPayer === values.parkingPayer;
    if (latest?.data.status === "submitted" && latest.data.operationId === operationId && latestMatchesValues) {
      if (!savedContinuation) throw new Error("trip_financial_continuation_missing");
      assertTripFinancialContinuationV1(savedContinuation.data);
      if (savedContinuation.data.sourceKind === "completed_ride_financials" &&
          savedContinuation.data.sourceEventId === current.data.endRideEventId) return latest;
      throw new Error("trip_financial_continuation_source_invalid");
    }
    throw new Error("completed_trip_financials_revision_conflict");
  }
  return next;
}
