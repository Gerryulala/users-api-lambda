import { z } from 'zod';
import { USER_ROLES, USER_STATUSES } from '../domain/user.js';

export const nombreSchema = z
  .string()
  .trim()
  .min(2, 'El nombre debe tener al menos 2 caracteres')
  .max(100, 'El nombre no puede exceder 100 caracteres');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'El email no puede exceder 254 caracteres')
  .pipe(z.email('Formato de email invalido'));

export const telefonoSchema = z
  .string()
  .regex(/^\d{10}$/, 'El telefono debe contener exactamente 10 digitos');

// Estructura oficial: 4 letras + AAMMDD + sexo (H/M) + 5 letras + homoclave + digito verificador.
export const curpSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$/, 'La CURP debe tener 18 caracteres con formato valido');

export const passwordSchema = z
  .string()
  .min(8, 'La contrasena debe tener al menos 8 caracteres')
  .max(72, 'La contrasena no puede exceder 72 caracteres');

export const rolSchema = z.enum(USER_ROLES);
export const estatusSchema = z.enum(USER_STATUSES);

export const createUserSchema = z
  .object({
    nombre: nombreSchema,
    email: emailSchema,
    telefono: telefonoSchema.optional(),
    curp: curpSchema.optional(),
    password: passwordSchema,
    rol: rolSchema.optional(),
    estatus: estatusSchema.optional(),
  })
  .strict();

export const updateUserSchema = z
  .object({
    nombre: nombreSchema.optional(),
    email: emailSchema.optional(),
    telefono: telefonoSchema.optional(),
    curp: curpSchema.optional(),
    password: passwordSchema.optional(),
    rol: rolSchema.optional(),
    estatus: estatusSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export const userIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'ID de usuario invalido'),
});

export const listUsersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1, 'page debe ser mayor o igual a 1').default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1, 'limit debe ser mayor o igual a 1')
      .max(100, 'limit no puede exceder 100')
      .default(10),
    estatus: estatusSchema.optional(),
  })
  .strict();

export type CreateUserBody = z.infer<typeof createUserSchema>;
export type UpdateUserBody = z.infer<typeof updateUserSchema>;
export type UserIdParams = z.infer<typeof userIdParamsSchema>;
export type ListUsersQueryParams = z.infer<typeof listUsersQuerySchema>;
