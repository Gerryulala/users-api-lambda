import type { Request, Response } from 'express';
import type { UserService } from '../services/user.service.js';
import { getActor, getValidated } from '../utils/request.js';
import type {
  CreateUserBody,
  ListUsersQueryParams,
  UpdateUserBody,
  UserIdParams,
} from '../validators/user.validator.js';

export class UserController {
  constructor(private readonly userService: UserService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const actor = getActor(req);
    const body = getValidated<CreateUserBody>(req, 'body');
    const user = await this.userService.create(body, actor);
    res.status(201).json(user);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const actor = getActor(req);
    const { id } = getValidated<UserIdParams>(req, 'params');
    const user = await this.userService.getById(id, actor);
    res.status(200).json(user);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const actor = getActor(req);
    const query = getValidated<ListUsersQueryParams>(req, 'query');
    const result = await this.userService.list(query, actor);
    res.status(200).json(result);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const actor = getActor(req);
    const { id } = getValidated<UserIdParams>(req, 'params');
    const body = getValidated<UpdateUserBody>(req, 'body');
    const user = await this.userService.update(id, body, actor);
    res.status(200).json(user);
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const actor = getActor(req);
    const { id } = getValidated<UserIdParams>(req, 'params');
    await this.userService.delete(id, actor);
    res.status(204).send();
  };
}
