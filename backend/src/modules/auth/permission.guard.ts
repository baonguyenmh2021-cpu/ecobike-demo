import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PERMISSIONS } from './permissions.decorator';
import { SessionService } from './session.service';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_PERMISSIONS, [context.getHandler(), context.getClass()],
    ) ?? [];
    if (!required.length) return true;
    const request = context.switchToHttp().getRequest<{
      auth?: Awaited<ReturnType<SessionService['me']>>;
    }>();
    if (!request.auth || required.some((code) => !request.auth?.permissions.includes(code))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác.');
    }
    return true;
  }
}
