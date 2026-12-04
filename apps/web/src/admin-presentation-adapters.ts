import type { AtomicRecordBatchRepository } from "../../../packages/core/src/repositories";
import type { RecordEnvelope } from "../../../packages/core/src/types";
import type { PersonIdentityService } from "../../../packages/application/src/person-identity-service";
import type { HistoricalCorrectionActorProvider } from "../../../packages/application/src/historical-correction-service";
import type { AdminPresentationServices } from "../../../packages/application/src/admin-presentation-services";
import type { OperatingConfigurationServiceV1 } from "../../../packages/application/src/operating-configuration-service";
import { createAdminIdentityPresentationAdapter } from "./admin-identity-presentation-adapter";
import { createMaintenanceExpenseCorrectionAdapter } from "./maintenance-expense-correction-runtime";
import { createComplianceHistoricalCorrectionService } from "./compliance-historical-correction";

/** All Admin-only presentation adapters are composed once beside the platform repository. */
export function createAdminPresentationAdapters(input: {
  identity: PersonIdentityService;
  correctionActorProvider: HistoricalCorrectionActorProvider;
  records: AtomicRecordBatchRepository;
  source: RecordEnvelope<unknown>["source"];
  driverRecords: AdminPresentationServices["driverRecords"];
  operatingConfiguration: OperatingConfigurationServiceV1;
}) {
  return Object.freeze({
    identity: createAdminIdentityPresentationAdapter(input),
    maintenance: createMaintenanceExpenseCorrectionAdapter(input.records, input.source, input.correctionActorProvider, input.operatingConfiguration),
    compliance: createComplianceHistoricalCorrectionService(input.records, input.correctionActorProvider, input.source),
  });
}
