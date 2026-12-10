import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LeadsService } from './leads.service';
import { Lead, LeadStatus } from './entities/lead.entity';
import { LeadNote } from './entities/lead-note.entity';
import { AgentsService } from '../agents/agents.service';
import { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { PropertiesService } from '../properties/properties.service';
import { UserRole } from '../users/entities/user.entity';

describe('LeadsService', () => {
  let service: LeadsService;

  const admin: AuthenticatedUser = {
    userId: 'admin-user',
    email: 'admin@test.com',
    role: UserRole.ADMIN,
  };
  const agente: AuthenticatedUser = {
    userId: 'agente-user',
    email: 'agente@test.com',
    role: UserRole.AGENTE,
  };
  const juan = { id: 'agent-1', firstName: 'Juan', lastName: 'Pérez' };
  const ana = { id: 'agent-2', firstName: 'Ana', lastName: 'López' };

  const manager = { update: jest.fn(), insert: jest.fn() };
  const leadsRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const notesRepo = { create: jest.fn(), save: jest.fn() };
  const agentsService = { findOne: jest.fn(), findByUserId: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    leadsRepo.manager.transaction.mockImplementation(
      (work: (m: typeof manager) => Promise<void>) => work(manager),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeadsService,
        { provide: getRepositoryToken(Lead), useValue: leadsRepo },
        { provide: getRepositoryToken(LeadNote), useValue: notesRepo },
        { provide: PropertiesService, useValue: {} },
        { provide: AgentsService, useValue: agentsService },
      ],
    }).compile();

    service = module.get<LeadsService>(LeadsService);
  });

  describe('findAll', () => {
    it('el admin ve todos y puede filtrar por agente', async () => {
      await service.findAll(admin, undefined, 'agent-2');

      expect(leadsRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { agent: { id: 'agent-2' } } }),
      );
    });

    it('el agente ve solo los suyos aunque pida los de otro', async () => {
      agentsService.findByUserId.mockResolvedValue(juan);

      await service.findAll(agente, LeadStatus.NUEVO, 'agent-2');

      expect(leadsRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: LeadStatus.NUEVO, agent: { id: 'agent-1' } },
        }),
      );
    });

    it('un usuario sin agente vinculado no ve ningún lead', async () => {
      agentsService.findByUserId.mockResolvedValue(null);

      await expect(service.findAll(agente)).resolves.toEqual([]);
      expect(leadsRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('lead ajeno', () => {
    beforeEach(() => {
      agentsService.findByUserId.mockResolvedValue(juan);
      leadsRepo.findOne.mockResolvedValue(null);
    });

    it('findOne busca solo entre los del agente y responde 404', async () => {
      await expect(service.findOne('lead-1', agente)).rejects.toThrow(
        NotFoundException,
      );
      expect(leadsRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'lead-1', agent: { id: 'agent-1' } },
        }),
      );
    });

    it('no permite cambiar el estado ni agregar notas', async () => {
      await expect(
        service.changeStatus('lead-1', { status: LeadStatus.GANADO }, agente),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.addNote('lead-1', { text: 'hola' }, agente),
      ).rejects.toThrow(NotFoundException);

      expect(manager.update).not.toHaveBeenCalled();
      expect(notesRepo.save).not.toHaveBeenCalled();
    });

    it('responde 404 si el usuario no tiene agente vinculado', async () => {
      agentsService.findByUserId.mockResolvedValue(null);

      await expect(service.findOne('lead-1', agente)).rejects.toThrow(
        NotFoundException,
      );
      expect(leadsRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('notas automáticas', () => {
    it('registra la transición de estado con su autor', async () => {
      leadsRepo.findOne.mockResolvedValue({
        id: 'lead-1',
        status: LeadStatus.NUEVO,
      });

      await service.changeStatus(
        'lead-1',
        { status: LeadStatus.CONTACTADO },
        admin,
      );

      expect(manager.update).toHaveBeenCalledWith(
        Lead,
        { id: 'lead-1' },
        { status: LeadStatus.CONTACTADO },
      );
      expect(manager.insert).toHaveBeenCalledWith(LeadNote, {
        lead: { id: 'lead-1' },
        authorUser: { id: 'admin-user' },
        text: 'Estado: nuevo → contactado',
      });
    });

    it.each([
      [juan, 'Agente: Juan Pérez → Ana López'],
      [null, 'Agente: sin asignar → Ana López'],
    ])('registra el cambio de agente (%#)', async (anterior, text) => {
      leadsRepo.findOne.mockResolvedValue({ id: 'lead-1', agent: anterior });
      agentsService.findOne.mockResolvedValue(ana);

      await service.assignAgent('lead-1', { agentId: ana.id }, admin);

      expect(manager.update).toHaveBeenCalledWith(
        Lead,
        { id: 'lead-1' },
        { agent: { id: 'agent-2' } },
      );
      expect(manager.insert).toHaveBeenCalledWith(
        LeadNote,
        expect.objectContaining({ text }),
      );
    });

    it('no crea nota si el estado o el agente no cambian', async () => {
      leadsRepo.findOne.mockResolvedValue({
        id: 'lead-1',
        status: LeadStatus.NUEVO,
        agent: juan,
      });
      agentsService.findOne.mockResolvedValue(juan);

      await service.changeStatus('lead-1', { status: LeadStatus.NUEVO }, admin);
      await service.assignAgent('lead-1', { agentId: juan.id }, admin);

      expect(leadsRepo.manager.transaction).not.toHaveBeenCalled();
    });
  });
});
