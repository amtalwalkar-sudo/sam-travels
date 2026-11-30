import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import type { OperatingConfigurationServiceV1 } from "./operating-configuration-service";
import { FeatureRecordService, type FeatureRecordOperationIdentityV1, type FeatureRecordSource } from "./feature-record-service";

export type FinanceLoanDetailsV1 = Readonly<{
  loanName: string;
  lenderName: string;
  loanAccountReference?: string;
  vehicleId: string;
  principalPaise: number;
  annualInterestRateBasisPoints: number;
  loanStartDate: string;
  tenureMonths: number;
  firstEmiDate: string;
}>;
export type FinanceLoanScheduleRowV1 = Readonly<{
  installmentNumber: number; dueDate: string; openingPrincipalPaise: number;
  interestPaise: number; installmentAmountPaise: number; principalComponentPaise: number;
  closingPrincipalPaise: number; finalAdjusted: boolean;
}>;
export type FinanceLoanScheduleOutputV1 = Readonly<{
  currencyCode: "INR"; principalPaise: number; annualInterestRateBasisPoints: number;
  tenureMonths: number; monthlyRateNumerator: number; monthlyRateDenominator: number;
  regularEmiPaise: number; rows: readonly FinanceLoanScheduleRowV1[];
  totalInterestPaise: number; totalScheduledPaymentsPaise: number;
}>;
export type FinanceLoanScheduleVersionV1 = Readonly<{
  version: number;
  createdAt: string;
  effectiveDate: string;
  calculationId: "finance.loan-monthly-reducing-balance.v1";
  calculationVersion: 1;
  inputSchemaVersion: 1;
  outputSchemaVersion: 1;
  input: Readonly<{
    principalPaise: number;
    annualInterestRateBasisPoints: number;
    tenureMonths: number;
    loanStartDate: string;
    firstEmiDate: string;
  }>;
  output: FinanceLoanScheduleOutputV1;
}>;
export type FinanceLoanRecordV1 = Readonly<{
  schemaVersion: 1;
  kind: "loan";
  details: FinanceLoanDetailsV1;
  currentScheduleVersion: number;
  scheduleVersions: readonly FinanceLoanScheduleVersionV1[];
  lifecycleState?: "active" | "closed";
}>;
export type FinanceLoanRecordValidator = (value: unknown) => asserts value is FinanceLoanRecordV1;
export type FinanceLoanScheduleBuilder = (
  version: number, details: FinanceLoanDetailsV1, createdAt: string,
) => FinanceLoanScheduleVersionV1;
export type FinanceLoanInputsChanged = (
  left: FinanceLoanDetailsV1, right: FinanceLoanDetailsV1,
) => boolean;
export type FinanceLoanVehicleDirectory = {
  getById(id: string): Promise<RecordEnvelope<{ lifecycleState: string }> | undefined>;
};
const PREFIX = "feature:finance:loan:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function recordId(uuid: string): string {
  if (typeof uuid !== "string" || !UUID.test(uuid)) throw new Error("finance_loan_uuid_invalid");
  return PREFIX + uuid.toLowerCase();
}
function assertRecordId(id: string): void {
  if (typeof id !== "string" || !id.startsWith(PREFIX) || recordId(id.slice(PREFIX.length)) !== id) {
    throw new Error("finance_loan_record_identity_invalid");
  }
}

/**
 * Finance owns loan aggregates and original EMI schedule history.
 * Schedule versions are embedded in the same CAS-protected record as the
 * current loan details so a details revision and schedule pointer commit atomically.
 */
export class FinanceLoanService {
  private readonly records: FeatureRecordService<FinanceLoanRecordV1>;

  constructor(
    repository: AtomicRecordRepository,
    private readonly vehicles: FinanceLoanVehicleDirectory,
    validate: FinanceLoanRecordValidator,
    private readonly buildScheduleVersion: FinanceLoanScheduleBuilder,
    _calculationInputsChanged: FinanceLoanInputsChanged,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly operatingConfiguration?: Pick<OperatingConfigurationServiceV1, "get" | "assertCurrent"> & Partial<Pick<OperatingConfigurationServiceV1, "getForReadOnly" | "getVehicleForReadOnly" | "assertVehicleCurrentForReadOnly">>,
  ) {
    this.records = new FeatureRecordService(repository, {
      featureId: "finance",
      recordIdPrefix: PREFIX,
      validate,
    }, now);
  }

  private async requireVehicle(
    vehicleId: string,
    expectedConfiguration?: Awaited<ReturnType<OperatingConfigurationServiceV1["get"]>>,
    allowUnselectedImport = false,
  ) {
    const configuration = expectedConfiguration ?? (allowUnselectedImport ? undefined : await this.operatingConfiguration?.get());
    if (configuration && configuration.vehicleId !== vehicleId) throw new Error("finance_loan_operating_vehicle_mismatch");
    const vehicle = await this.vehicles.getById(vehicleId);
    if (!vehicle) throw new Error("finance_loan_vehicle_not_found");
    if (vehicle.id !== vehicleId || !vehicleId.startsWith("feature:vehicle:")) {
      throw new Error("finance_loan_vehicle_identity_invalid");
    }
    return configuration;
  }

  async create(input: {
    uuid: string;
    details: FinanceLoanDetailsV1;
    source: FeatureRecordSource;
    operation?: FeatureRecordOperationIdentityV1;
    now?: string;
  }): Promise<RecordEnvelope<FinanceLoanRecordV1>> {
    const readOnlyVehicle = input.source === "import"
      ? undefined
      : await this.operatingConfiguration?.getVehicleForReadOnly?.();
    const operating = readOnlyVehicle
      ? undefined
      : await this.requireVehicle(input.details.vehicleId, undefined, input.source === "import");
    if (readOnlyVehicle && readOnlyVehicle.vehicleId !== input.details.vehicleId) {
      throw new Error("finance_loan_operating_vehicle_mismatch");
    }
    if (readOnlyVehicle) {
      const vehicle = await this.vehicles.getById(input.details.vehicleId);
      if (!vehicle) throw new Error("finance_loan_vehicle_not_found");
      if (vehicle.id !== input.details.vehicleId || !input.details.vehicleId.startsWith("feature:vehicle:")) {
        throw new Error("finance_loan_vehicle_identity_invalid");
      }
    }
    const createdAt = input.now ?? this.now();
    const data: FinanceLoanRecordV1 = {
      schemaVersion: 1,
      kind: "loan",
      details: Object.freeze({ ...input.details }),
      currentScheduleVersion: 1,
      scheduleVersions: [this.buildScheduleVersion(1, input.details, createdAt)],
      lifecycleState: "active",
    };
    if (readOnlyVehicle) await this.operatingConfiguration?.assertVehicleCurrentForReadOnly?.(readOnlyVehicle);\n    else if (operating) await this.operatingConfiguration?.assertCurrent(operating);
    return this.records.create({
      id: recordId(input.uuid),
      data,
      source: input.source,
      businessDate: input.details.loanStartDate,
      now: createdAt,
      operation: input.operation,
    });
  }

  /** Identity-only existence check for import/recovery; unlike getForReadOnly it is not scoped to the current operating vehicle. */
  async hasRecord(id: string): Promise<boolean> {
    assertRecordId(id);
    return (await this.records.get(id)) !== undefined;
  }

  async getForReadOnly(id: string): Promise<RecordEnvelope<FinanceLoanRecordV1> | undefined> {
    assertRecordId(id);
    const record = await this.records.get(id);
    if (!record) return undefined;
    const operatingVehicle = await this.operatingConfiguration?.getVehicleForReadOnly?.();
    // Match list(): a read-only lookup outside the configured vehicle is not visible.
    // Command-side get()/create() still fail closed on a vehicle mismatch.
    if (operatingVehicle && operatingVehicle.vehicleId !== record.data.details.vehicleId) return undefined;
    const vehicle = await this.vehicles.getById(record.data.details.vehicleId);
    if (!vehicle) throw new Error("finance_loan_vehicle_not_found");
    if (vehicle.id !== record.data.details.vehicleId || !record.data.details.vehicleId.startsWith("feature:vehicle:")) {
      throw new Error("finance_loan_vehicle_identity_invalid");
    }
    return record;
  }

  async get(id: string): Promise<RecordEnvelope<FinanceLoanRecordV1> | undefined> {
    assertRecordId(id);
    const record = await this.records.get(id);
    if (record) await this.requireVehicle(record.data.details.vehicleId);
    return record;
  }

  async list(): Promise<Array<RecordEnvelope<FinanceLoanRecordV1>>> {
    const records = await this.records.list();
    const operatingVehicle = this.operatingConfiguration
      ? await (this.operatingConfiguration.getVehicleForReadOnly
        ? this.operatingConfiguration.getVehicleForReadOnly()
        : this.operatingConfiguration.getForReadOnly
          ? this.operatingConfiguration.getForReadOnly()
          : this.operatingConfiguration.get())
      : undefined;
    const scoped = operatingVehicle
      ? records.filter(record => record.data.details.vehicleId === operatingVehicle.vehicleId)
      : records;
    for (const record of scoped) {
      assertRecordId(record.id);
      const vehicle = await this.vehicles.getById(record.data.details.vehicleId);
      if (!vehicle) throw new Error("finance_loan_vehicle_not_found");
      if (vehicle.id !== record.data.details.vehicleId || !vehicle.id.startsWith("feature:vehicle:")) {
        throw new Error("finance_loan_vehicle_identity_invalid");
      }
    }
    return scoped;
  }

  async update(_input: {
    id: string;
    expectedRevision: number;
    details: FinanceLoanDetailsV1;
  }): Promise<RecordEnvelope<FinanceLoanRecordV1>> {
    throw new Error("finance_loan_details_immutable");
  }
}
