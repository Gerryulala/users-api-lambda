import type {
  CreateUserRecord,
  UpdateUserRecord,
  UserRecord,
} from '../../src/domain/user.js';
import type {
  ListUsersFilter,
  ListUsersResult,
  UserRepository,
} from '../../src/repositories/user.repository.js';

function clone(record: UserRecord): UserRecord {
  return structuredClone(record);
}

/**
 * Repositorio en memoria con el mismo contrato que MongooseUserRepository.
 * Permite probar servicio y API sin MongoDB, incluyendo la unicidad de email.
 */
export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, UserRecord>();
  private sequence = 0;

  private nextId(): string {
    this.sequence += 1;
    return this.sequence.toString(16).padStart(24, '0');
  }

  private assertUniqueEmailHash(emailHash: string, ignoreId?: string): void {
    for (const user of this.users.values()) {
      if (user.emailHash === emailHash && user.id !== ignoreId) {
        throw Object.assign(new Error('Duplicate key'), { code: 11000 });
      }
    }
  }

  async create(data: CreateUserRecord): Promise<UserRecord> {
    this.assertUniqueEmailHash(data.emailHash);
    const now = new Date();
    const record: UserRecord = {
      id: this.nextId(),
      nombre: data.nombre,
      email: structuredClone(data.email),
      emailHash: data.emailHash,
      passwordHash: data.passwordHash,
      rol: data.rol,
      estatus: data.estatus,
      createdAt: now,
      updatedAt: now,
    };
    if (data.telefono !== undefined) {
      record.telefono = structuredClone(data.telefono);
    }
    if (data.curp !== undefined) {
      record.curp = structuredClone(data.curp);
    }
    this.users.set(record.id, record);
    return clone(record);
  }

  async findById(id: string): Promise<UserRecord | null> {
    const found = this.users.get(id);
    return found ? clone(found) : null;
  }

  async findByEmailHash(emailHash: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.emailHash === emailHash) {
        return clone(user);
      }
    }
    return null;
  }

  async list(filter: ListUsersFilter): Promise<ListUsersResult> {
    let items = [...this.users.values()];
    if (filter.estatus !== undefined) {
      items = items.filter((user) => user.estatus === filter.estatus);
    }
    items.sort((a, b) => {
      const byDate = b.createdAt.getTime() - a.createdAt.getTime();
      return byDate !== 0 ? byDate : b.id.localeCompare(a.id);
    });
    const total = items.length;
    const start = (filter.page - 1) * filter.limit;
    const pageItems = items.slice(start, start + filter.limit).map(clone);
    return { items: pageItems, total };
  }

  async updateById(id: string, data: UpdateUserRecord): Promise<UserRecord | null> {
    const existing = this.users.get(id);
    if (!existing) {
      return null;
    }
    if (data.emailHash !== undefined) {
      this.assertUniqueEmailHash(data.emailHash, id);
    }
    const updated = clone(existing);
    if (data.nombre !== undefined) updated.nombre = data.nombre;
    if (data.email !== undefined) updated.email = structuredClone(data.email);
    if (data.emailHash !== undefined) updated.emailHash = data.emailHash;
    if (data.telefono !== undefined) updated.telefono = structuredClone(data.telefono);
    if (data.curp !== undefined) updated.curp = structuredClone(data.curp);
    if (data.passwordHash !== undefined) updated.passwordHash = data.passwordHash;
    if (data.rol !== undefined) updated.rol = data.rol;
    if (data.estatus !== undefined) updated.estatus = data.estatus;
    updated.updatedAt = new Date();
    this.users.set(id, updated);
    return clone(updated);
  }

  async deleteById(id: string): Promise<boolean> {
    return this.users.delete(id);
  }

  clear(): void {
    this.users.clear();
    this.sequence = 0;
  }

  count(): number {
    return this.users.size;
  }
}
