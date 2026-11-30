import { Controller, Get } from '@nestjs/common';
import { VehicleTypesService } from './vehicle-types.service';

@Controller('vehicle-types')
export class VehicleTypesController {
  constructor(private readonly types: VehicleTypesService) {}

  @Get()
  async list() { return { data: await this.types.list() }; }
}
