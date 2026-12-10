import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Agent } from './entities/agent.entity';
import { CreateAgentDto } from './dto/create-agent.dto';
import { UpdateAgentDto } from './dto/update-agent.dto';
import { UsersService } from '../users/users.service';

@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(Agent)
    private readonly agentsRepository: Repository<Agent>,
    private readonly usersService: UsersService,
  ) {}

  async create(dto: CreateAgentDto): Promise<Agent> {
    const agent = this.agentsRepository.create({
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email,
      phone: dto.phone,
      photoUrl: dto.photoUrl,
    });

    if (dto.userId) {
      agent.user = await this.usersService.findOne(dto.userId);
    }

    return this.save(agent);
  }

  findAll(): Promise<Agent[]> {
    return this.agentsRepository.find({
      relations: { user: true },
      order: { firstName: 'ASC', lastName: 'ASC' },
    });
  }

  async findOne(id: string): Promise<Agent> {
    const agent = await this.agentsRepository.findOne({
      where: { id },
      relations: { user: true },
    });
    if (!agent) {
      throw new NotFoundException('Agente no encontrado');
    }
    return agent;
  }

  // Agente vinculado a un usuario; null si ese usuario no tiene agente
  findByUserId(userId: string): Promise<Agent | null> {
    return this.agentsRepository.findOne({ where: { user: { id: userId } } });
  }

  async update(id: string, dto: UpdateAgentDto): Promise<Agent> {
    const agent = await this.findOne(id);

    // undefined = "no vino en la request" (se conserva);
    // null = "vaciar el campo"
    const pick = <T>(value: T | undefined, current: T): T =>
      value === undefined ? current : value;

    Object.assign(agent, {
      firstName: pick(dto.firstName, agent.firstName),
      lastName: pick(dto.lastName, agent.lastName),
      email: pick(dto.email, agent.email),
      phone: pick(dto.phone, agent.phone),
      photoUrl: pick(dto.photoUrl, agent.photoUrl),
    });

    if (dto.userId !== undefined) {
      // un userId vacío (null) desvincula al agente de su usuario
      Object.assign(agent, {
        user: dto.userId ? await this.usersService.findOne(dto.userId) : null,
      });
    }

    return this.save(agent);
  }

  async remove(id: string): Promise<void> {
    const agent = await this.findOne(id);

    try {
      await this.agentsRepository.remove(agent);
    } catch (error) {
      // 23503 = violación de clave foránea (tiene propiedades o consultas)
      if (this.dbErrorCode(error) === '23503') {
        throw new ConflictException(
          'El agente tiene propiedades o consultas asignadas. Reasignalas antes de eliminarlo.',
        );
      }
      throw error;
    }
  }

  private async save(agent: Agent): Promise<Agent> {
    try {
      return await this.agentsRepository.save(agent);
    } catch (error) {
      // 23505 = valor duplicado: el usuario ya está vinculado a otro agente
      if (this.dbErrorCode(error) === '23505') {
        throw new ConflictException(
          'Ese usuario ya está vinculado a otro agente.',
        );
      }
      throw error;
    }
  }

  private dbErrorCode(error: unknown): string | undefined {
    return (error as { driverError?: { code?: string } }).driverError?.code;
  }
}
