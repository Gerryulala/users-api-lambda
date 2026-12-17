import type { AuthActor } from '../domain/auth.js';
import type {
  CreateUserInput,
  CreateUserRecord,
  ListUsersQuery,
  PaginatedUsers,
  UpdateUserInput,
  UpdateUserRecord,
  UserRecord,
  UserResponse,
} from '../domain/user.js';
import type { ListUsersFilter, UserRepository } from '../repositories/user.repository.js';
import type { CryptoService } from '../utils/crypto.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  isDuplicateKeyError,
} from '../utils/errors.js';
import type { PasswordHasher } from '../utils/password.js';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const EMAIL_AAD = 'email';
const TELEFONO_AAD = 'telefono';
const CURP_AAD = 'curp';

export interface UserServiceDeps {
  userRepository: UserRepository;
  crypto: CryptoService;
  passwordHasher: PasswordHasher;
}

export class UserService {
  private readonly userRepository: UserRepository;
  private readonly crypto: CryptoService;
  private readonly passwordHasher: PasswordHasher;

  constructor(deps: UserServiceDeps) {
    this.userRepository = deps.userRepository;
    this.crypto = deps.crypto;
    this.passwordHasher = deps.passwordHasher;
  }

  async create(input: CreateUserInput, actor?: AuthActor): Promise<UserResponse> {
    if (actor && actor.rol !== 'ADMIN') {
      throw new ForbiddenError('Solo un ADMIN puede crear usuarios');
    }

    const email = normalizeEmail(input.email);
    const emailHash = this.crypto.blindIndex(email);
    const existing = await this.userRepository.findByEmailHash(emailHash);
    if (existing) {
      throw new ConflictError('Ya existe un usuario con ese email');
    }

    const data: CreateUserRecord = {
      nombre: input.nombre,
      email: this.crypto.encrypt(email, EMAIL_AAD),
      emailHash,
      passwordHash: await this.passwordHasher.hash(input.password),
      rol: input.rol ?? 'USER',
      estatus: input.estatus ?? 'ACTIVO',
    };
    if (input.telefono !== undefined) {
      data.telefono = this.crypto.encrypt(input.telefono, TELEFONO_AAD);
    }
    if (input.curp !== undefined) {
      data.curp = this.crypto.encrypt(input.curp, CURP_AAD);
    }

    try {
      const created = await this.userRepository.create(data);
      return this.toResponse(created);
    } catch (error) {
      // Condicion de carrera: el indice unico de emailHash rechaza duplicados.
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('Ya existe un usuario con ese email');
      }
      throw error;
    }
  }

  async getById(id: string, actor: AuthActor): Promise<UserResponse> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new NotFoundError('Usuario no encontrado');
    }
    this.assertCanAccessUser(actor, user.id);
    return this.toResponse(user);
  }

  async list(query: ListUsersQuery, actor: AuthActor): Promise<PaginatedUsers> {
    if (actor.rol !== 'ADMIN') {
      throw new ForbiddenError('Solo un ADMIN puede listar usuarios');
    }

    const filter: ListUsersFilter = {
      page: query.page,
      limit: query.limit,
    };
    if (query.estatus !== undefined) {
      filter.estatus = query.estatus;
    }

    const { items, total } = await this.userRepository.list(filter);
    const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

    return {
      data: items.map((item) => this.toResponse(item)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async update(id: string, input: UpdateUserInput, actor: AuthActor): Promise<UserResponse> {
    const existing = await this.userRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Usuario no encontrado');
    }
    this.assertCanAccessUser(actor, existing.id);
    this.assertCanModifyPrivilegedFields(actor, existing, input);

    const data: UpdateUserRecord = {};

    if (input.nombre !== undefined) {
      data.nombre = input.nombre;
    }

    if (input.email !== undefined) {
      const email = normalizeEmail(input.email);
      const emailHash = this.crypto.blindIndex(email);
      const owner = await this.userRepository.findByEmailHash(emailHash);
      if (owner && owner.id !== existing.id) {
        throw new ConflictError('Ya existe un usuario con ese email');
      }
      data.email = this.crypto.encrypt(email, EMAIL_AAD);
      data.emailHash = emailHash;
    }

    if (input.telefono !== undefined) {
      data.telefono = this.crypto.encrypt(input.telefono, TELEFONO_AAD);
    }
    if (input.curp !== undefined) {
      data.curp = this.crypto.encrypt(input.curp, CURP_AAD);
    }
    if (input.password !== undefined) {
      data.passwordHash = await this.passwordHasher.hash(input.password);
    }
    if (input.rol !== undefined) {
      data.rol = input.rol;
    }
    if (input.estatus !== undefined) {
      data.estatus = input.estatus;
    }

    try {
      const updated = await this.userRepository.updateById(id, data);
      if (!updated) {
        throw new NotFoundError('Usuario no encontrado');
      }
      return this.toResponse(updated);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('Ya existe un usuario con ese email');
      }
      throw error;
    }
  }

  async delete(id: string, actor: AuthActor): Promise<void> {
    if (actor.rol !== 'ADMIN') {
      throw new ForbiddenError('Solo un ADMIN puede eliminar usuarios');
    }
    const deleted = await this.userRepository.deleteById(id);
    if (!deleted) {
      throw new NotFoundError('Usuario no encontrado');
    }
  }

  private assertCanAccessUser(actor: AuthActor, targetId: string): void {
    if (actor.rol !== 'ADMIN' && actor.id !== targetId) {
      throw new ForbiddenError('No tiene permisos para acceder a este usuario');
    }
  }

  private assertCanModifyPrivilegedFields(
    actor: AuthActor,
    existing: UserRecord,
    input: UpdateUserInput,
  ): void {
    if (actor.rol === 'ADMIN') {
      return;
    }
    if (input.rol !== undefined && input.rol !== existing.rol) {
      throw new ForbiddenError('Un usuario USER no puede cambiar su rol');
    }
    if (input.estatus !== undefined && input.estatus !== existing.estatus) {
      throw new ForbiddenError('Un usuario USER no puede cambiar su estatus');
    }
  }

  private toResponse(record: UserRecord): UserResponse {
    const response: UserResponse = {
      id: record.id,
      nombre: record.nombre,
      email: this.crypto.decrypt(record.email, EMAIL_AAD),
      rol: record.rol,
      estatus: record.estatus,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
    if (record.telefono !== undefined) {
      response.telefono = this.crypto.decrypt(record.telefono, TELEFONO_AAD);
    }
    if (record.curp !== undefined) {
      response.curp = this.crypto.decrypt(record.curp, CURP_AAD);
    }
    return response;
  }
}
