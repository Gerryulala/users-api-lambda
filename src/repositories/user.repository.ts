import mongoose from 'mongoose';
import type {
  CreateUserRecord,
  UpdateUserRecord,
  UserRecord,
  UserStatus,
} from '../domain/user.js';
import { UserModel, type EncryptedFieldDoc, type UserDoc } from '../models/user.model.js';

export interface ListUsersFilter {
  page: number;
  limit: number;
  estatus?: UserStatus;
}

export interface ListUsersResult {
  items: UserRecord[];
  total: number;
}

/**
 * Contrato del repositorio de usuarios. La capa de servicios depende de esta
 * interfaz, no de Mongoose, lo que permite probar la logica sin base de datos.
 */
export interface UserRepository {
  create(data: CreateUserRecord): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByEmailHash(emailHash: string): Promise<UserRecord | null>;
  list(filter: ListUsersFilter): Promise<ListUsersResult>;
  updateById(id: string, data: UpdateUserRecord): Promise<UserRecord | null>;
  deleteById(id: string): Promise<boolean>;
}

const { Types } = mongoose;

type UserLeanDoc = UserDoc & { _id: mongoose.Types.ObjectId };

function mapDoc(doc: UserLeanDoc): UserRecord {
  const record: UserRecord = {
    id: doc._id.toString(),
    nombre: doc.nombre,
    email: doc.email as EncryptedFieldDoc,
    emailHash: doc.emailHash,
    passwordHash: doc.passwordHash,
    rol: doc.rol,
    estatus: doc.estatus,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
  if (doc.telefono) {
    record.telefono = doc.telefono;
  }
  if (doc.curp) {
    record.curp = doc.curp;
  }
  return record;
}

export class MongooseUserRepository implements UserRepository {
  async create(data: CreateUserRecord): Promise<UserRecord> {
    const payload: Partial<UserDoc> = {
      nombre: data.nombre,
      email: data.email as EncryptedFieldDoc,
      emailHash: data.emailHash,
      passwordHash: data.passwordHash,
      rol: data.rol,
      estatus: data.estatus,
    };
    if (data.telefono) {
      payload.telefono = data.telefono as EncryptedFieldDoc;
    }
    if (data.curp) {
      payload.curp = data.curp as EncryptedFieldDoc;
    }
    const created = await UserModel.create(payload);
    return mapDoc(created.toObject() as UserLeanDoc);
  }

  async findById(id: string): Promise<UserRecord | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const doc = await UserModel.findById(id).lean<UserLeanDoc>().exec();
    return doc ? mapDoc(doc) : null;
  }

  async findByEmailHash(emailHash: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ emailHash }).lean<UserLeanDoc>().exec();
    return doc ? mapDoc(doc) : null;
  }

  async list(filter: ListUsersFilter): Promise<ListUsersResult> {
    const query: Record<string, unknown> = {};
    if (filter.estatus !== undefined) {
      query['estatus'] = filter.estatus;
    }
    const skip = (filter.page - 1) * filter.limit;

    const [docs, total] = await Promise.all([
      UserModel.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(filter.limit)
        .lean<UserLeanDoc[]>()
        .exec(),
      UserModel.countDocuments(query).exec(),
    ]);

    return { items: docs.map(mapDoc), total };
  }

  async updateById(id: string, data: UpdateUserRecord): Promise<UserRecord | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (data.nombre !== undefined) update['nombre'] = data.nombre;
    if (data.email !== undefined) update['email'] = data.email;
    if (data.emailHash !== undefined) update['emailHash'] = data.emailHash;
    if (data.telefono !== undefined) update['telefono'] = data.telefono;
    if (data.curp !== undefined) update['curp'] = data.curp;
    if (data.passwordHash !== undefined) update['passwordHash'] = data.passwordHash;
    if (data.rol !== undefined) update['rol'] = data.rol;
    if (data.estatus !== undefined) update['estatus'] = data.estatus;

    if (Object.keys(update).length === 0) {
      return this.findById(id);
    }

    const doc = await UserModel.findByIdAndUpdate(
      id,
      { $set: update },
      { returnDocument: 'after', runValidators: true },
    )
      .lean<UserLeanDoc | null>()
      .exec();

    return doc ? mapDoc(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) {
      return false;
    }
    const result = await UserModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }
}
