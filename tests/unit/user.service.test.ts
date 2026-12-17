import type { AuthActor } from '../../src/domain/auth.js';
import type { CreateUserInput } from '../../src/domain/user.js';
import { UserService, normalizeEmail } from '../../src/services/user.service.js';
import { CryptoService, parseEncryptionKey } from '../../src/utils/crypto.js';
import { ForbiddenError, NotFoundError } from '../../src/utils/errors.js';
import { BcryptPasswordHasher } from '../../src/utils/password.js';
import { InMemoryUserRepository } from '../helpers/in-memory-user.repository.js';
import { TEST_BLIND_INDEX_KEY, buildTestConfig } from '../helpers/harness.js';

function createService(): {
  service: UserService;
  repository: InMemoryUserRepository;
  crypto: CryptoService;
  passwordHasher: BcryptPasswordHasher;
} {
  const config = buildTestConfig();
  const repository = new InMemoryUserRepository();
  const crypto = new CryptoService(config.keyring, parseEncryptionKey(TEST_BLIND_INDEX_KEY));
  const passwordHasher = new BcryptPasswordHasher(config.bcryptRounds);
  const service = new UserService({ userRepository: repository, crypto, passwordHasher });
  return { service, repository, crypto, passwordHasher };
}

const adminActor: AuthActor = { id: '0000000000000000000000aa', rol: 'ADMIN' };

function baseCreateInput(overrides: Partial<CreateUserInput> = {}): CreateUserInput {
  return {
    nombre: 'Ana Perez',
    email: 'Ana.Perez@Example.com',
    telefono: '5512345678',
    curp: 'PEEA900101MDFRRN01',
    password: 'Password123!',
    ...overrides,
  };
}

describe('UserService.create', () => {
  it('crea usuario con valores por defecto, cifra campos sensibles y no expone password', async () => {
    const { service, repository, crypto } = createService();

    const response = await service.create(baseCreateInput(), adminActor);

    expect(response.nombre).toBe('Ana Perez');
    expect(response.email).toBe('ana.perez@example.com');
    expect(response.telefono).toBe('5512345678');
    expect(response.curp).toBe('PEEA900101MDFRRN01');
    expect(response.rol).toBe('USER');
    expect(response.estatus).toBe('ACTIVO');
    expect(response).not.toHaveProperty('password');
    expect(response).not.toHaveProperty('passwordHash');

    const stored = await repository.findById(response.id);
    expect(stored).not.toBeNull();
    if (!stored) return;

    // En reposo se guardan solo valores cifrados y el indice ciego.
    const serialized = JSON.stringify(stored);
    expect(serialized).not.toContain('ana.perez@example.com');
    expect(serialized).not.toContain('5512345678');
    expect(serialized).not.toContain('PEEA900101MDFRRN01');
    expect(serialized).not.toContain('Password123!');
    expect(stored.email).toMatchObject({ v: 1 });
    expect(stored.telefono).toMatchObject({ v: 1 });
    expect(stored.curp).toMatchObject({ v: 1 });
    expect(stored.emailHash).toBe(crypto.blindIndex('ana.perez@example.com'));
    expect(stored.passwordHash).not.toBe('Password123!');
    expect(stored.passwordHash.startsWith('$2')).toBe(true);
  });

  it('normaliza el email y rechaza duplicados sin distinguir mayusculas/espacios', async () => {
    const { service, repository } = createService();
    await service.create(baseCreateInput(), adminActor);

    await expect(
      service.create(baseCreateInput({ email: '  ana.perez@example.COM  ' }), adminActor),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(repository.count()).toBe(1);
  });

  it('respeta rol y estatus explicitos y omite telefono/curp opcionales', async () => {
    const { service } = createService();
    const input: CreateUserInput = {
      nombre: 'Admin Uno',
      email: 'admin@example.com',
      password: 'Password123!',
      rol: 'ADMIN',
      estatus: 'INACTIVO',
    };

    const response = await service.create(input);
    expect(response.rol).toBe('ADMIN');
    expect(response.estatus).toBe('INACTIVO');
    expect(response.telefono).toBeUndefined();
    expect(response.curp).toBeUndefined();
  });

  it('convierte el error de indice unico de Mongo (11000) en 409', async () => {
    const { service, repository } = createService();
    jest.spyOn(repository, 'findByEmailHash').mockResolvedValueOnce(null);
    jest.spyOn(repository, 'create').mockRejectedValueOnce({ code: 11000 });

    await expect(service.create(baseCreateInput(), adminActor)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('rechaza que un USER cree usuarios', async () => {
    const { service } = createService();
    await expect(
      service.create(baseCreateInput(), { id: 'x', rol: 'USER' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('UserService.getById', () => {
  it('permite consultar a un ADMIN, al propio usuario, y niega a otro USER', async () => {
    const { service } = createService();
    const owner = await service.create(baseCreateInput(), adminActor);
    const other = await service.create(
      baseCreateInput({ email: 'otro@example.com' }),
      adminActor,
    );

    const adminView = await service.getById(owner.id, { id: 'admin-id', rol: 'ADMIN' });
    expect(adminView.email).toBe('ana.perez@example.com');

    const selfView = await service.getById(owner.id, { id: owner.id, rol: 'USER' });
    expect(selfView.id).toBe(owner.id);

    await expect(
      service.getById(owner.id, { id: other.id, rol: 'USER' }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('devuelve 404 cuando el usuario no existe', async () => {
    const { service } = createService();
    await expect(
      service.getById('000000000000000000009999', adminActor),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('UserService.list', () => {
  it('pagina y filtra por estatus para ADMIN', async () => {
    const { service } = createService();
    await service.create(baseCreateInput({ email: 'u1@example.com' }), adminActor);
    await service.create(
      baseCreateInput({ email: 'u2@example.com', estatus: 'INACTIVO' }),
      adminActor,
    );
    await service.create(baseCreateInput({ email: 'u3@example.com' }), adminActor);

    const page1 = await service.list({ page: 1, limit: 2 }, adminActor);
    expect(page1.data).toHaveLength(2);
    expect(page1.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const page2 = await service.list({ page: 2, limit: 2 }, adminActor);
    expect(page2.data).toHaveLength(1);

    const inactive = await service.list({ page: 1, limit: 10, estatus: 'INACTIVO' }, adminActor);
    expect(inactive.data).toHaveLength(1);
    expect(inactive.data[0]?.email).toBe('u2@example.com');
    expect(inactive.pagination.total).toBe(1);

    const active = await service.list({ page: 1, limit: 10, estatus: 'ACTIVO' }, adminActor);
    expect(active.pagination.total).toBe(2);
    expect(active.pagination.totalPages).toBe(1);
  });

  it('devuelve totalPages 0 cuando no hay resultados', async () => {
    const { service } = createService();
    const result = await service.list({ page: 1, limit: 10 }, adminActor);
    expect(result).toEqual({
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
  });

  it('rechaza listar a un USER', async () => {
    const { service } = createService();
    await expect(
      service.list({ page: 1, limit: 10 }, { id: 'u', rol: 'USER' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('UserService.update', () => {
  it('permite al ADMIN actualizar rol, estatus, nombre y password', async () => {
    const { service, repository, passwordHasher } = createService();
    const created = await service.create(baseCreateInput(), adminActor);

    const updated = await service.update(
      created.id,
      {
        nombre: 'Ana Actualizada',
        rol: 'ADMIN',
        estatus: 'INACTIVO',
        password: 'NuevaPassword456!',
      },
      adminActor,
    );

    expect(updated.nombre).toBe('Ana Actualizada');
    expect(updated.rol).toBe('ADMIN');
    expect(updated.estatus).toBe('INACTIVO');
    expect(updated).not.toHaveProperty('passwordHash');
    expect(updated.updatedAt).toBeDefined();

    const stored = await repository.findById(created.id);
    expect(stored).not.toBeNull();
    expect(await passwordHasher.compare('NuevaPassword456!', stored?.passwordHash ?? '')).toBe(true);
  });

  it('permite al propio USER actualizar su perfil pero no su rol ni estatus', async () => {
    const { service, repository } = createService();
    const created = await service.create(baseCreateInput(), adminActor);
    const self: AuthActor = { id: created.id, rol: 'USER' };

    const updated = await service.update(
      created.id,
      { nombre: 'Nuevo Nombre', email: 'nuevo@example.com' },
      self,
    );
    expect(updated.nombre).toBe('Nuevo Nombre');
    expect(updated.email).toBe('nuevo@example.com');
    const stored = await repository.findById(created.id);
    expect(JSON.stringify(stored)).not.toContain('nuevo@example.com');

    await expect(service.update(created.id, { rol: 'ADMIN' }, self)).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
    await expect(
      service.update(created.id, { estatus: 'INACTIVO' }, self),
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('impide que un USER actualice a otro usuario', async () => {
    const { service } = createService();
    const owner = await service.create(baseCreateInput(), adminActor);

    await expect(
      service.update(owner.id, { nombre: 'Hack' }, { id: 'otro-id', rol: 'USER' }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rechaza email duplicado en actualizacion y permite conservar el propio', async () => {
    const { service } = createService();
    const first = await service.create(baseCreateInput(), adminActor);
    await service.create(baseCreateInput({ email: 'segundo@example.com' }), adminActor);

    await expect(
      service.update(first.id, { email: 'SEGUNDO@example.com' }, adminActor),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const sameEmail = await service.update(
      first.id,
      { email: 'ANA.PEREZ@example.com', telefono: '5599999999' },
      adminActor,
    );
    expect(sameEmail.email).toBe('ana.perez@example.com');
    expect(sameEmail.telefono).toBe('5599999999');
  });

  it('devuelve 404 si el usuario no existe', async () => {
    const { service } = createService();
    await expect(
      service.update('000000000000000000009999', { nombre: 'Nadie' }, adminActor),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('UserService.delete', () => {
  it('permite eliminar solo a ADMIN y devuelve 404 si no existe', async () => {
    const { service, repository } = createService();
    const created = await service.create(baseCreateInput(), adminActor);

    await expect(
      service.delete(created.id, { id: created.id, rol: 'USER' }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await service.delete(created.id, adminActor);
    expect(await repository.findById(created.id)).toBeNull();
    expect(repository.count()).toBe(0);

    await expect(service.delete(created.id, adminActor)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('normalizeEmail', () => {
  it('recorta espacios y convierte a minusculas', () => {
    expect(normalizeEmail('  User@Example.COM ')).toBe('user@example.com');
  });
});
