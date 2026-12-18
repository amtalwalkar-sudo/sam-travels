import type { RecordEnvelope } from "../../../packages/core/src/types";
import type { AtomicRecordRepository } from "../../../packages/core/src/repositories";
import { PersonIdentityService } from "../../../packages/application/src/person-identity-service";
import { PersistentBusinessPersonRepository } from "./person-identity-adapters";
import { createCredentialVault } from "./secure-vault";

let identityService: PersonIdentityService | undefined;

/** Bind durable identity and discard the obsolete Admin PIN credential on upgrade. */
export async function initializePersonIdentityRuntime(
  records: AtomicRecordRepository,
  source: RecordEnvelope<unknown>["source"],
): Promise<PersonIdentityService> {
  if (identityService) throw new Error("person_identity_runtime_already_initialized");
  const vault = createCredentialVault();
  const unlockable = vault as typeof vault & { unlockAutomatically?: () => Promise<void> };
  await unlockable.unlockAutomatically?.();
  await vault.remove("sam-travels-admin-pin-v1");
  identityService = new PersonIdentityService(
    new PersistentBusinessPersonRepository(records, source),
  );
  return identityService;
}

export function getPersonIdentityService(): PersonIdentityService {
  if (!identityService) throw new Error("person_identity_runtime_not_initialized");
  return identityService;
}
