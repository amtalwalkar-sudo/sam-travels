import type { CorrectionActorV1 } from "../../domain/src/historical-correction";
import {
  assertBusinessPersonV1,
  toCorrectionActorV1,
  type BusinessPersonV1,
  type BusinessRoleV1,
  type PersonActorSessionV1,
} from "../../domain/src/person-identity";

export interface BusinessPersonRepository {
  get(personId: string): Promise<BusinessPersonV1 | undefined>;
  save?(person: BusinessPersonV1): Promise<BusinessPersonV1>;
  remove?(personId: string): Promise<void>;
  list?(): Promise<BusinessPersonV1[]>;
}

/**
 * Single-installation identity and attribution service.
 * Admin role activation is intentionally PIN-free for the current single-driver,
 * single-admin deployment. Role membership and active person status remain validated.
 */
export class PersonIdentityService {
  private activeActor?: CorrectionActorV1;

  constructor(
    private readonly people: BusinessPersonRepository,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async listPeople(): Promise<BusinessPersonV1[]> {
    if (!this.people.list) throw new Error("business_person_repository_list_unavailable");
    return this.people.list();
  }

  async registerPerson(person: BusinessPersonV1): Promise<BusinessPersonV1> {
    assertBusinessPersonV1(person);
    if (!this.people.save) throw new Error("business_person_repository_read_only");
    if (await this.people.get(person.personId)) throw new Error("business_person_already_exists");

    const people = await this.listPeople();
    const adminExists = people.some(existing =>
      existing.status === "active" && existing.roles.includes("admin"));
    if (adminExists) {
      await this.requireAdmin();
    } else if (!person.roles.includes("admin")) {
      throw new Error("business_initial_admin_required");
    }

    const saved = await this.people.save(person);
    if (!adminExists && person.roles.includes("admin")) {
      this.activeActor = toCorrectionActorV1(person, { personId: person.personId, role: "admin" });
    }
    return saved;
  }

  async updatePerson(person: BusinessPersonV1): Promise<BusinessPersonV1> {
    assertBusinessPersonV1(person);
    if (!this.people.save) throw new Error("business_person_repository_read_only");
    await this.requireAdmin();
    if (!await this.people.get(person.personId)) throw new Error("business_person_not_found");
    return this.people.save(person);
  }

  async activate(personId: string, role: BusinessRoleV1): Promise<CorrectionActorV1> {
    this.activeActor = undefined;
    const person = await this.people.get(personId);
    if (!person) throw new Error("business_person_not_found");
    assertBusinessPersonV1(person);
    const session: PersonActorSessionV1 = { personId, role };
    const actor = toCorrectionActorV1(person, session);
    this.activeActor = actor;
    return actor;
  }

  async currentActor(): Promise<CorrectionActorV1> {
    if (!this.activeActor) throw new Error("business_actor_not_active");
    const person = await this.people.get(this.activeActor.actorId);
    if (!person || person.status !== "active" || !person.roles.includes(this.activeActor.role)) {
      this.activeActor = undefined;
      throw new Error("business_actor_not_active");
    }
    return this.activeActor;
  }

  clear(): void {
    this.activeActor = undefined;
  }

  private async requireAdmin(): Promise<CorrectionActorV1> {
    const actor = await this.currentActor();
    if (actor.role !== "admin") throw new Error("business_admin_authority_required");
    return actor;
  }
}
