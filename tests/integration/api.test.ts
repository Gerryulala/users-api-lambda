import request from 'supertest';
import type { TestHarness } from '../helpers/harness.js';
import { createTestHarness } from '../helpers/harness.js';
import type { Logger } from '../../src/utils/logger.js';

let harness: TestHarness;
let adminId: string;
let userToken: string;
let adminToken: string;

async function seedUsers(): Promise<void> {
  const admin = await harness.userService.create({
    nombre: 'Admin Principal',
    email: 'admin@example.com',
    password: 'Admin1234!',
    rol: 'ADMIN',
  });
  adminId = admin.id;

  await harness.userService.create({
    nombre: 'Usuario Normal',
    email: 'user@example.com',
    password: 'User1234!',
    telefono: '5512345678',
    curp: 'PEEA900101MDFRRN01',
  });

  const adminLogin = await request(harness.app)
    .post('/auth/login')
    .send({ email: 'admin@example.com', password: 'Admin1234!' });
  adminToken = adminLogin.body.accessToken;

  const userLogin = await request(harness.app)
    .post('/auth/login')
    .send({ email: 'user@example.com', password: 'User1234!' });
  userToken = userLogin.body.accessToken;
}

beforeEach(async () => {
  harness = createTestHarness();
  await seedUsers();
});

describe('health y manejo de rutas', () => {
  it('GET /health responde 200 sin exponer x-powered-by', async () => {
    const response = await request(harness.app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('ruta inexistente responde 404 con formato de error consistente', async () => {
    const response = await request(harness.app).get('/no-existe');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Ruta no encontrada' },
    });
  });

  it('propaga/acepta correlation id en la respuesta', async () => {
    const response = await request(harness.app)
      .get('/health')
      .set('x-correlation-id', 'corr-123');
    expect(response.headers['x-correlation-id']).toBe('corr-123');

    const generated = await request(harness.app).get('/health');
    const generatedId: unknown = generated.headers['x-correlation-id'];
    expect(typeof generatedId).toBe('string');
    expect((generatedId as string).length).toBeGreaterThan(10);
  });
});

describe('POST /auth/login', () => {
  it('devuelve token con credenciales validas', async () => {
    const response = await request(harness.app)
      .post('/auth/login')
      .send({ email: 'USER@example.com', password: 'User1234!' });

    expect(response.status).toBe(200);
    expect(response.body.tokenType).toBe('Bearer');
    expect(response.body.expiresIn).toBe('1h');
    expect(typeof response.body.accessToken).toBe('string');
    expect(JSON.stringify(response.body)).not.toContain('User1234!');
  });

  it('responde 401 con credenciales invalidas', async () => {
    const response = await request(harness.app)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'Incorrecta123' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('responde 400 con validacion clara cuando faltan campos', async () => {
    const response = await request(harness.app)
      .post('/auth/login')
      .send({ email: 'no-es-email' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'email' }),
        expect.objectContaining({ field: 'password' }),
      ]),
    );
  });
});

describe('POST /users', () => {
  const newUser = {
    nombre: 'Nuevo Usuario',
    email: 'nuevo@example.com',
    telefono: '5511112222',
    curp: 'PEEA900101MDFRRN01',
    password: 'Password123!',
  };

  it('responde 401 sin token o con token invalido', async () => {
    const withoutToken = await request(harness.app).post('/users').send(newUser);
    expect(withoutToken.status).toBe(401);

    const badToken = await request(harness.app)
      .post('/users')
      .set('Authorization', 'Bearer token-invalido')
      .send(newUser);
    expect(badToken.status).toBe(401);
  });

  it('responde 403 cuando el token es de rol USER', async () => {
    const response = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${userToken}`)
      .send(newUser);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('crea usuario como ADMIN (201) sin devolver password', async () => {
    const response = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(newUser);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      nombre: 'Nuevo Usuario',
      email: 'nuevo@example.com',
      telefono: '5511112222',
      curp: 'PEEA900101MDFRRN01',
      rol: 'USER',
      estatus: 'ACTIVO',
    });
    expect(response.body.id).toMatch(/^[0-9a-f]{24}$/);
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('emailHash');
  });

  it('responde 400 por validacion y 409 por email duplicado', async () => {
    const invalid = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nombre: 'A', email: 'mal', telefono: '123', password: 'corta' });

    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    const fields = invalid.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['nombre', 'email', 'telefono', 'password']));

    const duplicate = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...newUser, email: 'ADMIN@example.com' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
  });

  it('rechaza campos desconocidos por validacion estricta', async () => {
    const response = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...newUser, campoExtra: true });
    expect(response.status).toBe(400);
  });

  it('responde 400 ante JSON malformado', async () => {
    const response = await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'application/json')
      .send('{"nombre": ');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('GET /users/:id', () => {
  it('ADMIN y el propio usuario pueden consultar; otro USER recibe 403', async () => {
    const adminView = await request(harness.app)
      .get(`/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminView.status).toBe(200);
    expect(adminView.body.email).toBe('admin@example.com');

    const own = await request(harness.app)
      .get(`/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(own.status).toBe(200);

    const userLogin = await request(harness.app)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'User1234!' });
    const userId = (
      await harness.repository.findByEmailHash(
        harness.crypto.blindIndex('user@example.com'),
      )
    )?.id;

    const self = await request(harness.app)
      .get(`/users/${userId}`)
      .set('Authorization', `Bearer ${userLogin.body.accessToken}`);
    expect(self.status).toBe(200);
    expect(self.body).toMatchObject({
      nombre: 'Usuario Normal',
      email: 'user@example.com',
      telefono: '5512345678',
      curp: 'PEEA900101MDFRRN01',
    });

    const forbidden = await request(harness.app)
      .get(`/users/${adminId}`)
      .set('Authorization', `Bearer ${userLogin.body.accessToken}`);
    expect(forbidden.status).toBe(403);
  });

  it('responde 400 con id invalido y 404 con id inexistente', async () => {
    const badId = await request(harness.app)
      .get('/users/no-es-objectid')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(harness.app)
      .get('/users/00000000000000000000ffff')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('GET /users', () => {
  it('lista paginado con filtro opcional por estatus', async () => {
    await request(harness.app)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nombre: 'Inactivo Dos',
        email: 'inactivo@example.com',
        password: 'Password123!',
        estatus: 'INACTIVO',
      });

    const page1 = await request(harness.app)
      .get('/users?page=1&limit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(page1.body.data[0]).not.toHaveProperty('passwordHash');

    const inactive = await request(harness.app)
      .get('/users?estatus=INACTIVO')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(inactive.status).toBe(200);
    expect(inactive.body.data).toHaveLength(1);
    expect(inactive.body.data[0].email).toBe('inactivo@example.com');
    expect(inactive.body.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
  });

  it('responde 403 a USER y 400 con query invalida', async () => {
    const forbidden = await request(harness.app)
      .get('/users')
      .set('Authorization', `Bearer ${userToken}`);
    expect(forbidden.status).toBe(403);

    const invalid = await request(harness.app)
      .get('/users?page=0&limit=500&estatus=OTRO')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('PATCH /users/:id', () => {
  it('el propio USER actualiza su perfil pero no puede cambiar su rol (403)', async () => {
    const user = await harness.repository.findByEmailHash(
      harness.crypto.blindIndex('user@example.com'),
    );

    const updated = await request(harness.app)
      .patch(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ nombre: 'Usuario Editado', telefono: '5598765432' });
    expect(updated.status).toBe(200);
    expect(updated.body.nombre).toBe('Usuario Editado');
    expect(updated.body.telefono).toBe('5598765432');

    const escalate = await request(harness.app)
      .patch(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ rol: 'ADMIN' });
    expect(escalate.status).toBe(403);

    const bodyEmpty = await request(harness.app)
      .patch(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({});
    expect(bodyEmpty.status).toBe(400);
  });

  it('ADMIN puede cambiar rol y estatus', async () => {
    const user = await harness.repository.findByEmailHash(
      harness.crypto.blindIndex('user@example.com'),
    );
    const response = await request(harness.app)
      .patch(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rol: 'ADMIN', estatus: 'INACTIVO' });

    expect(response.status).toBe(200);
    expect(response.body.rol).toBe('ADMIN');
    expect(response.body.estatus).toBe('INACTIVO');
  });
});

describe('DELETE /users/:id', () => {
  it('solo ADMIN elimina y luego el usuario devuelve 404', async () => {
    const user = await harness.repository.findByEmailHash(
      harness.crypto.blindIndex('user@example.com'),
    );

    const forbidden = await request(harness.app)
      .delete(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(forbidden.status).toBe(403);

    const deleted = await request(harness.app)
      .delete(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(204);
    expect(deleted.text).toBe('');

    const missing = await request(harness.app)
      .get(`/users/${user?.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
  });
});

describe('errores internos', () => {
  it('responde 500 generico y no registra mensaje/stack sensible', async () => {
    const entries: unknown[] = [];
    const capture = (message: string, fields?: Record<string, unknown>): void => {
      entries.push({ message, fields });
    };
    const logger: Logger = {
      debug: capture,
      info: capture,
      warn: capture,
      error: capture,
    };
    const failingHarness = createTestHarness({ logger });
    failingHarness.repository.list = async () => {
      throw new Error('detalle-secreto-de-mongodb-con-credenciales');
    };

    await failingHarness.userService.create({
      nombre: 'Admin',
      email: 'admin2@example.com',
      password: 'Admin1234!',
      rol: 'ADMIN',
    });
    const login = await request(failingHarness.app)
      .post('/auth/login')
      .send({ email: 'admin2@example.com', password: 'Admin1234!' });

    const response = await request(failingHarness.app)
      .get('/users')
      .set('Authorization', `Bearer ${login.body.accessToken}`);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' },
    });
    expect(JSON.stringify(response.body)).not.toContain('detalle-secreto');

    const logs = JSON.stringify(entries);
    expect(logs).not.toContain('detalle-secreto');
    expect(logs).not.toContain('Admin1234!');
    expect(logs).not.toContain('accessToken');
    expect(logs).not.toContain('stack');
  });
});
