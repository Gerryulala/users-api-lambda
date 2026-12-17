import 'dotenv/config';
import { z } from 'zod';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { loadConfig } from '../config/env.js';
import { createContainer } from '../container.js';
import {
  curpSchema,
  emailSchema,
  nombreSchema,
  passwordSchema,
  telefonoSchema,
} from '../validators/user.validator.js';

const seedEnvSchema = z.object({
  SEED_ADMIN_NOMBRE: nombreSchema.default('Administrador'),
  SEED_ADMIN_EMAIL: emailSchema,
  SEED_ADMIN_PASSWORD: passwordSchema,
  SEED_ADMIN_TELEFONO: telefonoSchema.optional(),
  SEED_ADMIN_CURP: curpSchema.optional(),
});

async function main(): Promise<void> {
  const parsed = seedEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Variables de seed invalidas: ${problems}`);
  }

  const config = loadConfig();
  const container = createContainer(config);
  await connectDatabase(config.mongo);

  try {
    const seed = parsed.data;
    const input = {
      nombre: seed.SEED_ADMIN_NOMBRE,
      email: seed.SEED_ADMIN_EMAIL,
      password: seed.SEED_ADMIN_PASSWORD,
      rol: 'ADMIN' as const,
      estatus: 'ACTIVO' as const,
      ...(seed.SEED_ADMIN_TELEFONO !== undefined ? { telefono: seed.SEED_ADMIN_TELEFONO } : {}),
      ...(seed.SEED_ADMIN_CURP !== undefined ? { curp: seed.SEED_ADMIN_CURP } : {}),
    };

    const emailHash = container.crypto.blindIndex(input.email);
    const existing = await container.userRepository.findByEmailHash(emailHash);
    if (existing) {
      container.logger.info('seed_admin_exists', { userId: existing.id, rol: existing.rol });
      return;
    }

    const created = await container.userService.create(input);
    container.logger.info('seed_admin_created', { userId: created.id, rol: created.rol });
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      message: 'seed_admin_failed',
      errorName: error instanceof Error ? error.name : 'UnknownError',
      detail: error instanceof Error ? error.message : undefined,
    }),
  );
  process.exit(1);
});
