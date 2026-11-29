import { describe, expect, it } from "vitest";
import { PersonIdentityService } from "../packages/application/src/person-identity-service";
import type { BusinessPersonV1 } from "../packages/domain/src/person-identity";

describe("PIN-free person identity service", () => {
  it("switches Driver and Admin roles for the same person without a PIN or expiring session", async () => {
    const person: BusinessPersonV1 = {
      schemaVersion: 1, personId: "person-1", displayName: "Business owner",
      roles: ["driver", "admin"], status: "active",
    };
    const people = new Map<string, BusinessPersonV1>();
    const identity = new PersonIdentityService({
      get: async id => people.get(id),
      list: async () => [...people.values()],
      save: async value => { people.set(value.personId, value); return value; },
      remove: async id => { people.delete(id); },
    });
    people.set("existing-driver", {
      schemaVersion: 1, personId: "existing-driver", displayName: "Existing Driver",
      roles: ["driver"], status: "active",
    });
    await expect(identity.activate("person-1", "admin")).rejects.toThrow("business_person_not_found");
    await identity.registerPerson(person);
    const driver = await identity.activate("person-1", "driver");
    const admin = await identity.activate("person-1", "admin");
    expect(driver.actorId).toBe(admin.actorId);
    expect(driver.role).toBe("driver");
    expect(admin).toEqual({ role: "admin", actorId: "person-1" });
    await expect(identity.updatePerson({ ...person, displayName: "Driver update" }))
      .rejects.toThrow("business_admin_authority_required");
    const admin = await identity.activate("person-1", "admin");
    const secondPerson: BusinessPersonV1 = {
      schemaVersion: 1, personId: "person-2", displayName: "Second person",
      roles: ["driver"], status: "active",
    };
    await identity.registerPerson(secondPerson);
    await identity.updatePerson({ ...secondPerson, displayName: "Updated second person" });
    expect(people.get("person-2")?.displayName).toBe("Updated second person");
    expect(admin).toEqual({ role: "admin", actorId: "person-1" });
  });

  it("revokes an active session when the persisted person loses the active role", async () => {
    const person: BusinessPersonV1 = {
      schemaVersion: 1, personId: "person-admin", displayName: "Admin",
      roles: ["driver", "admin"], status: "active",
    };
    const people = new Map([[person.personId, person]]);
    const identity = new PersonIdentityService({
      get: async id => people.get(id),
      list: async () => [...people.values()],
      save: async value => { people.set(value.personId, value); return value; },
      remove: async id => { people.delete(id); },
    });
    await identity.activate(person.personId, "admin");
    await identity.updatePerson({ ...person, roles: ["driver"] });
    await expect(identity.currentActor()).rejects.toThrow("business_actor_not_active");
    await expect(identity.registerPerson({
      schemaVersion: 1, personId: "another-person", displayName: "Another",
      roles: ["driver"], status: "active",
    })).rejects.toThrow("business_initial_admin_required");
  });

  it("allows the first Admin to bootstrap without a credential and rejects a non-Admin first enrolment", async () => {
    const people = new Map<string, BusinessPersonV1>();
    const identity = new PersonIdentityService({
      get: async id => people.get(id),
      list: async () => [...people.values()],
      save: async value => { people.set(value.personId, value); return value; },
    });
    await expect(identity.registerPerson({
      schemaVersion: 1, personId: "driver-only", displayName: "Driver",
      roles: ["driver"], status: "active",
    })).rejects.toThrow("business_initial_admin_required");
    const admin = {
      schemaVersion: 1 as const, personId: "owner", displayName: "Owner",
      roles: ["driver", "admin"] as const, status: "active" as const,
    };
    await identity.registerPerson(admin);
    expect(await identity.currentActor()).toEqual({ role: "admin", actorId: "owner" });
  });
});
