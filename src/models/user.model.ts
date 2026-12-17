import mongoose, { type Model } from 'mongoose';
import { USER_ROLES, USER_STATUSES, type UserRole, type UserStatus } from '../domain/user.js';

const { Schema, model, models } = mongoose;

export interface EncryptedFieldDoc {
  v: number;
  iv: string;
  tag: string;
  ct: string;
}

export interface UserDoc {
  nombre: string;
  email: EncryptedFieldDoc;
  emailHash: string;
  telefono?: EncryptedFieldDoc | undefined;
  curp?: EncryptedFieldDoc | undefined;
  passwordHash: string;
  rol: UserRole;
  estatus: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

const encryptedFieldSchema = new Schema<EncryptedFieldDoc>(
  {
    v: { type: Number, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    ct: { type: String, required: true },
  },
  { _id: false },
);

const userSchema = new Schema<UserDoc>(
  {
    nombre: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: encryptedFieldSchema, required: true },
    // Indice ciego HMAC del email normalizado: permite unicidad y busqueda en login
    // sin almacenar el email en claro.
    emailHash: { type: String, required: true },
    telefono: { type: encryptedFieldSchema, required: false },
    curp: { type: encryptedFieldSchema, required: false },
    passwordHash: { type: String, required: true },
    rol: { type: String, enum: USER_ROLES, required: true, default: 'USER' },
    estatus: { type: String, enum: USER_STATUSES, required: true, default: 'ACTIVO' },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'users',
  },
);

// Indice unico que garantiza unicidad del email a nivel base de datos.
userSchema.index({ emailHash: 1 }, { unique: true, name: 'uniq_email_hash' });
// Indice para listados paginados filtrados por estatus.
userSchema.index({ estatus: 1, createdAt: -1 }, { name: 'idx_estatus_created_at' });

export const UserModel: Model<UserDoc> =
  (models['User'] as Model<UserDoc> | undefined) ?? model<UserDoc>('User', userSchema);
