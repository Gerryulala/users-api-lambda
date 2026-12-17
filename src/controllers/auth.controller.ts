import type { Request, Response } from 'express';
import type { AuthService } from '../services/auth.service.js';
import { getValidated } from '../utils/request.js';
import type { LoginBody } from '../validators/auth.validator.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  login = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<LoginBody>(req, 'body');
    const result = await this.authService.login(body);
    res.status(200).json(result);
  };
}
