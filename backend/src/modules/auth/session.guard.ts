import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { SessionService } from './session.service';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: { cookie?: string };
      auth?: Awaited<ReturnType<SessionService['me']>>;
    }>();
    const token = this.sessions.tokenFromCookie(request.headers.cookie);
    request.auth = await this.sessions.me(token);
    return true;
  }
}
