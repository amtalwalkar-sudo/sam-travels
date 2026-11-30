import type { AtomicRecordRepository } from "../../../packages/core/src/repositories";
import type { RecordAuthorV1, RecordEnvelope } from "../../../packages/core/src/types";
import { assertBusinessPersonV1, type BusinessPersonV1 } from "../../../packages/domain/src/person-identity";
import { driverRecordId } from "../../../packages/domain/src/driver-record-identity";
import { assertDriverRecordV1, type DriverRecordV1 } from "../../../packages/features/driver-records";
import type { BusinessPersonRepository } from "../../../packages/application/src/person-identity-service";

const PERSON_PREFIX = "identity:person:";

/** Person profiles share the existing versioned record store on both PWA and Android. */
export class PersistentBusinessPersonRepository implements BusinessPersonRepository {
  constructor(
    private readonly records: AtomicRecordRepository,
    private readonly source: RecordEnvelope<unknown>["source"],
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async get(personId: string): Promise<BusinessPersonV1 | undefined> {
    const row = await this.records.get<BusinessPersonV1>(PERSON_PREFIX + personId);
    if (!row || row.deletedAt) return undefined;
    try { assertBusinessPersonV1(row.data); }
    catch { throw new Error("business_person_record_invalid"); }
    if (row.data.personId !== personId) throw new Error("business_person_record_invalid");
    return row.data;
  }

  async list(): Promise<BusinessPersonV1[]> {
    const rows = await this.records.list<BusinessPersonV1>();
    return rows.filter(row => row.id.startsWith(PERSON_PREFIX) && !row.deletedAt).map(row => {
      try { assertBusinessPersonV1(row.data); }
      catch { throw new Error("business_person_record_invalid"); }
      if (row.id !== PERSON_PREFIX + row.data.personId) throw new Error("business_person_record_invalid");
      return row.data;
    });
  }

  async remove(personId: string): Promise<void> {
    // First-Admin bootstrap rollback is retained as a tombstone, never a hard delete.
    const id = PERSON_PREFIX + personId;
    const current = await this.records.get<BusinessPersonV1>(id);
    if (!current || current.deletedAt) return;
    const timestamp = this.now();
    const next: RecordEnvelope<BusinessPersonV1> = {
      ...current, updatedAt: timestamp, revision: current.revision + 1, deletedAt: timestamp,
    };
    const committed = await this.records.compareAndSet(id, current.revision, next);
    if (!committed) throw new Error("business_person_rollback_revision_conflict");
  }

  async save(person: BusinessPersonV1): Promise<BusinessPersonV1> {
    assertBusinessPersonV1(person);
    const id = PERSON_PREFIX + person.personId;
    const current = await this.records.get<BusinessPersonV1>(id);
    const timestamp = this.now();
    const next: RecordEnvelope<BusinessPersonV1> = {
      id, schemaVersion: 1, createdAt: current?.createdAt ?? timestamp,
      updatedAt: timestamp, source: this.source, revision: (current?.revision ?? 0) + 1,
      data: person,
    };
    const committed = await this.records.compareAndSet(id, current?.revision ?? null, next);
    if (!committed) throw new Error("business_person_revision_conflict");
    return person;
  }
}

const DRIVER_PERSON_LINK_PREFIX = "identity:driver-person-link:";
export type DriverPersonLinkV1 = Readonly<{ schemaVersion: 1; driverId: string; personId: string }>;
export async function getDriverPersonLink(records: AtomicRecordRepository, driverId: string): Promise<DriverPersonLinkV1 | undefined> {
  const row = await records.get<DriverPersonLinkV1>(DRIVER_PERSON_LINK_PREFIX + driverId);
  if (!row || row.deletedAt) return undefined;
  if (row.data.schemaVersion !== 1 || row.data.driverId !== driverId || !row.data.personId) throw new Error("driver_person_link_invalid");
  return row.data;
}
/** Resolve the same linked Driver actor used by the Android native Work overlay. */
export async function resolveDriverRecordAuthor(
  records: AtomicRecordRepository, driverId: string,
): Promise<RecordAuthorV1> {
  let id: string;
  try { id = driverRecordId(driverId); } catch { throw new Error("driver_person_profile_missing"); }
  const driverRow = await records.get<DriverRecordV1>(id);
  if (!driverRow || driverRow.deletedAt) throw new Error("driver_person_profile_missing");
  try { assertDriverRecordV1(driverRow.data); } catch { throw new Error("driver_person_profile_invalid"); }
  if (driverRow.data.driverId !== driverId || driverRow.data.lifecycleState !== "active") {
    throw new Error("driver_person_profile_invalid");
  }
  const link = await getDriverPersonLink(records, driverId);
  if (!link) throw new Error("driver_person_link_missing");
  const personRow = await records.get<BusinessPersonV1>(PERSON_PREFIX + link.personId);
  if (!personRow || personRow.deletedAt) throw new Error("driver_person_identity_missing");
  try { assertBusinessPersonV1(personRow.data); } catch { throw new Error("driver_person_identity_invalid"); }
  if (personRow.data.personId !== link.personId || personRow.data.status !== "active" ||
      !personRow.data.roles.includes("driver")) throw new Error("driver_person_identity_inactive");
  return { personId: link.personId, role: "driver" };
}

export async function saveDriverPersonLink(records: AtomicRecordRepository, source: RecordEnvelope<unknown>["source"], driverId: string, personId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(driverId) || !/^[A-Za-z0-9_-]{1,128}$/.test(personId)) throw new Error("driver_person_link_invalid");
  const id = DRIVER_PERSON_LINK_PREFIX + driverId;
  const current = await records.get<DriverPersonLinkV1>(id);
  const now = new Date().toISOString();
  const next: RecordEnvelope<DriverPersonLinkV1> = { id, schemaVersion: 1, createdAt: current?.createdAt ?? now, updatedAt: now, source, revision: (current?.revision ?? 0) + 1, data: { schemaVersion: 1, driverId, personId } };
  if (!await records.compareAndSet(id, current?.revision ?? null, next)) throw new Error("driver_person_link_revision_conflict");
}

export async function removeDriverPersonLink(records: AtomicRecordRepository, driverId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(driverId)) throw new Error("driver_person_link_invalid");
  const id = DRIVER_PERSON_LINK_PREFIX + driverId;
  const current = await records.get<DriverPersonLinkV1>(id);
  if (!current || current.deletedAt) return;
  if (current.data.schemaVersion !== 1 || current.data.driverId !== driverId || !current.data.personId) {
    throw new Error("driver_person_link_invalid");
  }
  const now = new Date().toISOString();
  const tombstone: RecordEnvelope<DriverPersonLinkV1> = {
    ...current, updatedAt: now, revision: current.revision + 1, deletedAt: now,
  };
  if (!await records.compareAndSet(id, current.revision, tombstone)) {
    throw new Error("driver_person_link_revision_conflict");
  }
}
