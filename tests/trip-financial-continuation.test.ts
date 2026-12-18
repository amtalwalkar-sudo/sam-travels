import {describe,expect,it} from "vitest";
import {
  assertTripFinancialContinuationV1,
  createTripFinancialContinuationV1,
  tripFinancialContinuationId,
  type TripFinancialContinuationV1,
} from "../packages/domain/src/trip-financial-continuation";

const now="2026-12-02T03:00:00.000Z";

describe("durable trip-financial continuation contract",()=>{
  it("creates a stable continuation identity for either financial obligation type",()=>{
    const fee=createTripFinancialContinuationV1({tripId:"cancelled-trip",sourceKind:"cancellation_fee",sourceEventId:"cancel-event",now});
    const fare=createTripFinancialContinuationV1({tripId:"completed-trip",sourceKind:"completed_ride_financials",sourceEventId:"end-event",now});
    expect(fee).toMatchObject({continuationId:"work:trip-financial-continuation:cancelled-trip",status:"pending",sourceKind:"cancellation_fee"});
    expect(fare).toMatchObject({continuationId:"work:trip-financial-continuation:completed-trip",status:"pending",sourceKind:"completed_ride_financials"});
    expect(tripFinancialContinuationId("cancelled-trip")).toBe(fee.continuationId);
    expect(()=>assertTripFinancialContinuationV1(fee)).not.toThrow();
    expect(()=>assertTripFinancialContinuationV1(fare)).not.toThrow();
  });

  it("accepts native Android UTC timestamps with nanosecond precision", () => {
    const nativeInstant = "2026-12-02T10:29:16.123456789Z";
    const nativeRecord = createTripFinancialContinuationV1({
      tripId: "native-trip",
      sourceKind: "completed_ride_financials",
      sourceEventId: "native-end-ride",
      now: nativeInstant,
    });
    expect(nativeRecord.createdAt).toBe(nativeInstant);
    expect(() => assertTripFinancialContinuationV1(nativeRecord)).not.toThrow();
  });

  it("rejects malformed identities, timestamps, and completion acknowledgements",()=>{
    const base=createTripFinancialContinuationV1({tripId:"trip-1",sourceKind:"cancellation_fee",sourceEventId:"cancel-1",now});
    expect(()=>tripFinancialContinuationId("../trip")).toThrow("trip_id_invalid");
    expect(()=>assertTripFinancialContinuationV1({...base,continuationId:"work:trip-financial-continuation:other"})).toThrow("trip_financial_continuation_invalid");
    expect(()=>assertTripFinancialContinuationV1({...base,updatedAt:"not-a-date"})).toThrow("trip_financial_continuation_invalid");
    expect(()=>assertTripFinancialContinuationV1({...base,status:"completed"})).toThrow("trip_financial_continuation_completion_invalid");
  });

  it("requires a durable attempt identity before an attempt can be acknowledged",()=>{
    const base=createTripFinancialContinuationV1({tripId:"trip-2",sourceKind:"completed_ride_financials",sourceEventId:"end-2",now});
    const attempting:TripFinancialContinuationV1={...base,status:"attempting",attemptEventId:"attempt-1",attemptTransitionAt:now,updatedAt:now};
    expect(()=>assertTripFinancialContinuationV1(attempting)).not.toThrow();
    expect(()=>assertTripFinancialContinuationV1({...attempting,attemptEventId:undefined})).toThrow("trip_financial_continuation_attempt_invalid");
    const completed:TripFinancialContinuationV1={...attempting,status:"completed",completedEventId:"attempt-1",completedAt:now,updatedAt:now};
    expect(()=>assertTripFinancialContinuationV1(completed)).not.toThrow();
  });
});
