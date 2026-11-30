import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSIONS = 'ecobike_required_permissions';

export const Permissions = (...codes: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, codes);
