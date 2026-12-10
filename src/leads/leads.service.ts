import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { Lead, LeadStatus } from './entities/lead.entity';
import { LeadNote } from './entities/lead-note.entity';
import { CreateLeadDto } from './dto/create-lead.dto';
import { ChangeLeadStatusDto } from './dto/change-lead-status.dto';
import { AssignAgentDto } from './dto/assign-agent.dto';
import { CreateLeadNoteDto } from './dto/create-lead-note.dto';
import { PropertiesService } from '../properties/properties.service';
import { AgentsService } from '../agents/agents.service';
import { Agent } from '../agents/entities/agent.entity';
import { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { UserRole } from '../users/entities/user.entity';

@Injectable()
export class LeadsService {
  constructor(
    @InjectRepository(Lead)
    private readonly leadsRepository: Repository<Lead>,
    @InjectRepository(LeadNote)
    private readonly leadNotesRepository: Repository<LeadNote>,
    private readonly propertiesService: PropertiesService,
    private readonly agentsService: AgentsService,
  ) {}

  async create(dto: CreateLeadDto): Promise<Lead> {
    const lead = this.leadsRepository.create({
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email,
      phone: dto.phone,
      message: dto.message,
      source: dto.source,
    });

    if (dto.propertyId) {
      const property = await this.propertiesService.findOne(dto.propertyId);
      lead.property = property;
      // si la propiedad tiene agente, se lo asignamos de entrada
      lead.agent = property.agent;
    }

    return this.leadsRepository.save(lead);
  }

  async findAll(
    user: AuthenticatedUser,
    status?: string,
    agentId?: string,
  ): Promise<Lead[]> {
    const where: FindOptionsWhere<Lead> = {};
    if (status) where.status = status as LeadStatus;

    if (user.role === UserRole.AGENTE) {
      // Un agente ve solo lo suyo: el filtro agentId de la URL se ignora
      const agent = await this.agentsService.findByUserId(user.userId);
      if (!agent) return [];
      where.agent = { id: agent.id };
    } else if (agentId) {
      where.agent = { id: agentId };
    }

    return this.leadsRepository.find({
      where,
      relations: { property: true, agent: true, notes: true },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, user: AuthenticatedUser): Promise<Lead> {
    const where: FindOptionsWhere<Lead> = { id };

    if (user.role === UserRole.AGENTE) {
      const agent = await this.agentsService.findByUserId(user.userId);
      if (!agent) throw new NotFoundException('Lead no encontrado');
      where.agent = { id: agent.id };
    }

    const lead = await this.leadsRepository.findOne({
      where,
      relations: {
        property: true,
        agent: true,
        notes: { authorUser: true },
      },
      order: { notes: { createdAt: 'ASC' } },
    });
    // Un lead ajeno da 404 y no 403, para no revelar que existe
    if (!lead) {
      throw new NotFoundException('Lead no encontrado');
    }
    return lead;
  }

  async assignAgent(
    id: string,
    dto: AssignAgentDto,
    user: AuthenticatedUser,
  ): Promise<Lead> {
    const lead = await this.findOne(id, user);
    const newAgent = await this.agentsService.findOne(dto.agentId);
    if (lead.agent?.id === newAgent.id) return lead;

    const agentName = (agent?: Agent | null) =>
      agent ? `${agent.firstName} ${agent.lastName}` : 'sin asignar';

    await this.updateWithNote(
      id,
      { agent: { id: newAgent.id } },
      `Agente: ${agentName(lead.agent)} → ${agentName(newAgent)}`,
      user,
    );
    return this.findOne(id, user);
  }

  async changeStatus(
    id: string,
    dto: ChangeLeadStatusDto,
    user: AuthenticatedUser,
  ): Promise<Lead> {
    const lead = await this.findOne(id, user);
    if (lead.status === dto.status) return lead;

    await this.updateWithNote(
      id,
      { status: dto.status },
      `Estado: ${lead.status} → ${dto.status}`,
      user,
    );
    return this.findOne(id, user);
  }

  async addNote(
    leadId: string,
    dto: CreateLeadNoteDto,
    user: AuthenticatedUser,
  ): Promise<LeadNote> {
    const lead = await this.findOne(leadId, user);

    const note = this.leadNotesRepository.create({
      lead,
      authorUser: { id: user.userId },
      text: dto.text,
    });

    return this.leadNotesRepository.save(note);
  }

  // En una transacción: o se guardan el cambio y su nota, o ninguno de los dos
  private async updateWithNote(
    leadId: string,
    changes: { status: LeadStatus } | { agent: { id: string } },
    text: string,
    user: AuthenticatedUser,
  ): Promise<void> {
    await this.leadsRepository.manager.transaction(async (manager) => {
      await manager.update(Lead, { id: leadId }, changes);
      await manager.insert(LeadNote, {
        lead: { id: leadId },
        authorUser: { id: user.userId },
        text,
      });
    });
  }
}
