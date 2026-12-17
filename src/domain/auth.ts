import type { UserRole } from './user.js';

export interface AuthActor {
  id: string;
  rol: UserRole;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
}
