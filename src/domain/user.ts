import type { EncryptedField } from '../utils/crypto.js';

export const USER_ROLES = ['ADMIN', 'USER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['ACTIVO', 'INACTIVO'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Representacion interna almacenada en MongoDB (nunca se devuelve tal cual). */
export interface UserRecord {
  id: string;
  nombre: string;
  email: EncryptedField;
  emailHash: string;
  telefono?: EncryptedField;
  curp?: EncryptedField;
  passwordHash: string;
  rol: UserRole;
  estatus: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserRecord {
  nombre: string;
  email: EncryptedField;
  emailHash: string;
  telefono?: EncryptedField;
  curp?: EncryptedField;
  passwordHash: string;
  rol: UserRole;
  estatus: UserStatus;
}

export interface UpdateUserRecord {
  nombre?: string;
  email?: EncryptedField;
  emailHash?: string;
  telefono?: EncryptedField;
  curp?: EncryptedField;
  passwordHash?: string;
  rol?: UserRole;
  estatus?: UserStatus;
}

/** DTO publico: datos descifrados y sin password. */
export interface UserResponse {
  id: string;
  nombre: string;
  email: string;
  telefono?: string;
  curp?: string;
  rol: UserRole;
  estatus: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserInput {
  nombre: string;
  email: string;
  telefono?: string | undefined;
  curp?: string | undefined;
  password: string;
  rol?: UserRole | undefined;
  estatus?: UserStatus | undefined;
}

export interface UpdateUserInput {
  nombre?: string | undefined;
  email?: string | undefined;
  telefono?: string | undefined;
  curp?: string | undefined;
  password?: string | undefined;
  rol?: UserRole | undefined;
  estatus?: UserStatus | undefined;
}

export interface ListUsersQuery {
  page: number;
  limit: number;
  estatus?: UserStatus | undefined;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedUsers {
  data: UserResponse[];
  pagination: PaginationMeta;
}
