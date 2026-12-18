import type { AtomicRecordBatchRepository, RecordRepository } from "../../core/src/repositories";
import type { RecordAuthorV1, RecordEnvelope } from "../../core/src/types";
import { RecordFormWorkingCopyRepository } from "./record-form-working-copy-repository";
import { SharedFormRuntime } from "./shared-form-runtime";
import { TRIP_CANCELLATION_FEE_FORM_V1, TRIP_COMPLETED_FINANCIALS_FORM_V1 } from "./driver-form-definitions";
import { TripFinancialService, submitCompletedTripFinancials, TRIP_FINANCIAL_OBLIGATION_PREFIX, type CancellationFeeObligation, type CompletedTripFinancialObligation, type CompletedTripFinancialValues, type TripFinancialCorrectionReaderV1 } from "./trip-financial-service";
import type { TripFinancialCorrectionServiceV1 } from "./trip-financial-correction-service";

/**
 * Owns durable trip-financial form construction and submission wiring.
 * React workspaces bind to this application runtime; they do not construct
 * working-copy repositories, generic form runtimes, or financial services.
 */
export function createTripFinancialFormRuntimeV1(
  records: RecordRepository & AtomicRecordBatchRepository,
  source: RecordEnvelope<unknown>["source"],
  currentAuthor?: (tripId: string) => Promise<RecordAuthorV1>,
  corrections?: TripFinancialCorrectionServiceV1,
) {
  const financials = new TripFinancialService(records, source, undefined, currentAuthor,
    corrections as TripFinancialCorrectionReaderV1 | undefined);
  const workingCopies = new RecordFormWorkingCopyRepository(records, source);
  const forms = new SharedFormRuntime(workingCopies, {
    submit: async command => {
      if (command.action !== "submit") throw new Error("unsupported_trip_financial_form");
      if (command.formId === TRIP_CANCELLATION_FEE_FORM_V1.id) {
        return financials.submitCancellationFee(
          command.instanceId,
          command.values.cancellationFeePaise as number,
          command.operationId,
        );
      }
      if (command.formId === TRIP_COMPLETED_FINANCIALS_FORM_V1.id) {
        const author = currentAuthor ? await currentAuthor(command.instanceId) : undefined;
        return submitCompletedTripFinancials(
          records, source, command.instanceId,
          command.values as unknown as CompletedTripFinancialValues,
          command.operationId, undefined, author,
        );
      }
      throw new Error("unsupported_trip_financial_form");
    },
  });
  async function openCopy(definition: typeof TRIP_CANCELLATION_FEE_FORM_V1 | typeof TRIP_COMPLETED_FINANCIALS_FORM_V1, tripId: string) {
    // The Android Room reader validates the trip identity on every read.
    // Seed it in the first atomic write so a cross-client reader can never
    // observe a half-initialized working copy between open() and update().
    let copy = await forms.open(definition, tripId, { tripId });
    if (copy.values.tripId !== tripId) copy = await forms.update(definition, copy, "tripId", tripId);
    return copy;
  }

  async function openCancellationFeeDraftCopy(tripId: string) {
    const copy = await openCopy(TRIP_CANCELLATION_FEE_FORM_V1, tripId);
    return Object.freeze({ values: copy.values, revision: copy.revision });
  }

  async function openCancellationFeeDraft(tripId: string) {
    return (await openCancellationFeeDraftCopy(tripId)).values;
  }

  async function updateCancellationFeeDraft(tripId: string, amountPaise: number | "", expectedRevision?: number): Promise<number> {
    const copy = await openCopy(TRIP_CANCELLATION_FEE_FORM_V1, tripId);
    if (expectedRevision !== undefined && copy.revision !== expectedRevision) throw new Error("form_copy_revision_conflict");
    return (await forms.update(TRIP_CANCELLATION_FEE_FORM_V1, copy, "cancellationFeePaise", amountPaise)).revision;
  }

  async function submitCancellationFeeDraft(tripId: string, amountPaise: number, expectedRevision?: number): Promise<unknown> {
    let copy = await openCopy(TRIP_CANCELLATION_FEE_FORM_V1, tripId);
    if (copy.status === "pending") {
      // Once an immutable pending intent exists, an older caller revision may
      // replay it safely only when the exact submitted payload still matches.
      // This covers retries after the service advanced multiple fields before
      // the durable intent was written; edits remain strict-revision guarded.
      if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 0 || expectedRevision > copy.revision)) {
        throw new Error("form_copy_revision_conflict");
      }
      if (copy.submission?.values.cancellationFeePaise !== amountPaise) {
        throw new Error("form_copy_pending_payload_conflict");
      }
      return forms.submit(TRIP_CANCELLATION_FEE_FORM_V1, copy);
    }
    if (expectedRevision !== undefined && copy.revision !== expectedRevision) throw new Error("form_copy_revision_conflict");
    if (copy.values.cancellationFeePaise !== amountPaise) {
      copy = await forms.update(TRIP_CANCELLATION_FEE_FORM_V1, copy, "cancellationFeePaise", amountPaise);
    }
    return forms.submit(TRIP_CANCELLATION_FEE_FORM_V1, copy);
  }

  async function listPendingCompletedTripFinancials() {
    const rows = await records.list<CompletedTripFinancialObligation>();
    return rows.filter(row => row.id.startsWith(TRIP_FINANCIAL_OBLIGATION_PREFIX) && !row.deletedAt &&
      row.data?.kind === "completed_ride_financials" && row.data.status === "pending");
  }

  async function openCompletedTripFinancialDraftCopy(tripId: string) {
    const copy = await openCopy(TRIP_COMPLETED_FINANCIALS_FORM_V1, tripId);
    return Object.freeze({ values: copy.values, revision: copy.revision });
  }

  async function openCompletedTripFinancialDraft(tripId: string) {
    return (await openCompletedTripFinancialDraftCopy(tripId)).values;
  }

  async function updateCompletedTripFinancialDraft(tripId: string, fieldId: string, value: unknown, expectedRevision?: number): Promise<number> {
    const copy = await openCopy(TRIP_COMPLETED_FINANCIALS_FORM_V1, tripId);
    if (expectedRevision !== undefined && copy.revision !== expectedRevision) throw new Error("form_copy_revision_conflict");
    return (await forms.update(TRIP_COMPLETED_FINANCIALS_FORM_V1, copy, fieldId, value)).revision;
  }

  async function submitCompletedTripFinancialDraft(tripId: string, values: CompletedTripFinancialValues, expectedRevision?: number): Promise<unknown> {
    let copy = await openCopy(TRIP_COMPLETED_FINANCIALS_FORM_V1, tripId);
    if (copy.status === "pending") {
      // A pending submission is immutable. Permit a retry from an older UI
      // revision only when it exactly identifies this already-persisted payload.
      // Any new payload is rejected below, and non-pending writes still require
      // exact revision equality.
      if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 0 || expectedRevision > copy.revision)) {
        throw new Error("form_copy_revision_conflict");
      }
      if (Object.entries(values).some(([field, value]) => copy.submission?.values[field] !== value)) {
        throw new Error("form_copy_pending_payload_conflict");
      }
      return forms.submit(TRIP_COMPLETED_FINANCIALS_FORM_V1, copy);
    }
    if (expectedRevision !== undefined && copy.revision !== expectedRevision) throw new Error("form_copy_revision_conflict");
    for (const [field, value] of Object.entries(values)) {
      if (copy.values[field] !== value) {
        copy = await forms.update(TRIP_COMPLETED_FINANCIALS_FORM_V1, copy, field, value);
      }
    }
    return forms.submit(TRIP_COMPLETED_FINANCIALS_FORM_V1, copy);
  }

  return Object.freeze({
    financials,
    corrections,
    listSubmittedTripFinancialRecords: () => financials.submittedTripFinancialRecords(),
    listPendingCancellationFees: (): Promise<readonly RecordEnvelope<CancellationFeeObligation>[]> =>
      financials.pendingCancellationFees(),
    openCancellationFeeDraft,
    openCancellationFeeDraftCopy,
    updateCancellationFeeDraft,
    submitCancellationFeeDraft,
    listPendingCompletedTripFinancials,
    openCompletedTripFinancialDraft,
    openCompletedTripFinancialDraftCopy,
    updateCompletedTripFinancialDraft,
    submitCompletedTripFinancialDraft,
  });
}

export type TripFinancialFormRuntimeV1 = ReturnType<typeof createTripFinancialFormRuntimeV1>;
