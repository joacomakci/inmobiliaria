import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AgentsService } from './agents.service';
import { Agent } from './entities/agent.entity';
import { UsersService } from '../users/users.service';

describe('AgentsService', () => {
  let service: AgentsService;
  const repo = { findOne: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AgentsService,
        { provide: getRepositoryToken(Agent), useValue: repo },
        { provide: UsersService, useValue: {} },
      ],
    }).compile();

    service = module.get<AgentsService>(AgentsService);
  });

  it('findByUserId busca por el usuario vinculado', async () => {
    const agent = { id: 'agent-1' };
    repo.findOne.mockResolvedValue(agent);

    await expect(service.findByUserId('user-1')).resolves.toBe(agent);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { user: { id: 'user-1' } },
    });
  });

  it('findByUserId devuelve null si el usuario no tiene agente', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.findByUserId('user-1')).resolves.toBeNull();
  });
});
