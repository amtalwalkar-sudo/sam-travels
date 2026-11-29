import type { RecordEnvelope } from "../../../packages/core/src/types";
import type { AtomicRecordRepository } from "../../../packages/core/src/repositories";
import { PersonIdentityService } from "../../../packages/application/src/person-identity-service";
import { PersistentBusinessPersonRepository } from "./person-identity-adapters";

let identityService: PersonIdentityService | undefined;

/** Bind durable identity for the single-business installation. */
export async function initializePersonIdentityRuntime(
  records: AtomicRecordRepository,
  source: RecordEnvelope<unknown>["source"],
): Promise<PersonIdentityService> {
  if (identityService) throw new Error("person_identity_runtime_already_initialized");
  identityService = new PersonIdentityService(
    new PersistentBusinessPersonRepository(records, source),
  );
  return identityService;
}

export function getPersonIdentityService(): PersonIdentityService {
  if (!identityService) throw new Error("person_identity_runtime_not_initialized");
  return identityService;
}
