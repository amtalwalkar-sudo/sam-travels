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
    expect(driver).toEqual({ role: "driver", actorId: "person-1" });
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
  it("restores the sole active Admin actor after a fresh service instance", async () => {
    const admin: BusinessPersonV1 = {
      schemaVersion: 1, personId: "persisted-admin", displayName: "Operator",
      roles: ["driver", "admin"], status: "active",
    };
    const people = new Map([[admin.personId, admin]]);
    const repository = {
      get: async (id: string) => people.get(id),
      list: async () => [...people.values()],
      save: async (value: BusinessPersonV1) => { people.set(value.personId, value); return value; },
    };
    const restartedIdentity = new PersonIdentityService(repository);
    await expect(restartedIdentity.currentActor()).resolves.toEqual({
      role: "admin", actorId: "persisted-admin",
    });
  });

  it("does not guess an actor when more than one active Admin exists", async () => {
    const people = new Map<string, BusinessPersonV1>([
      ["admin-a", { schemaVersion: 1, personId: "admin-a", displayName: "A", roles: ["admin"], status: "active" }],
      ["admin-b", { schemaVersion: 1, personId: "admin-b", displayName: "B", roles: ["admin"], status: "active" }],
    ]);
    const identity = new PersonIdentityService({
      get: async id => people.get(id),
      list: async () => [...people.values()],
      save: async value => { people.set(value.personId, value); return value; },
    });
    await expect(identity.currentActor()).rejects.toThrow("business_actor_not_active");
  });

  it("allows the only active Driver identity to be promoted to the first Admin during bootstrap", async () => {
    const driver: BusinessPersonV1 = {
      schemaVersion: 1, personId: "sole-driver", displayName: "Operator",
      roles: ["driver"], status: "active",
    };
    const people = new Map([[driver.personId, driver]]);
    const identity = new PersonIdentityService({
      get: async id => people.get(id),
      list: async () => [...people.values()],
      save: async value => { people.set(value.personId, value); return value; },
    });
    await identity.updatePerson({ ...driver, roles: ["driver", "admin"] });
    await expect(identity.currentActor()).resolves.toEqual({
      role: "admin", actorId: "sole-driver",
    });
  });

});
