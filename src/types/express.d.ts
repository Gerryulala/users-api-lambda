import type { AuthActor } from '../domain/auth.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthActor | undefined;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}

export {};
