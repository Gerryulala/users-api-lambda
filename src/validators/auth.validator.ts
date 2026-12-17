import { z } from 'zod';

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(1, 'El email es requerido').pipe(z.email('Formato de email invalido')),
    password: z.string().min(1, 'La contrasena es requerida'),
  })
  .strict();

export type LoginBody = z.infer<typeof loginSchema>;
