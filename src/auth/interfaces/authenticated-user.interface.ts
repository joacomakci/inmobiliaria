import { UserRole } from '../../users/entities/user.entity';

// Lo que JwtStrategy.validate() deja en request.user
export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: UserRole;
}
