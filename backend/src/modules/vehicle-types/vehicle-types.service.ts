import { Injectable } from '@nestjs/common';
import { VehicleTypesRepository } from './vehicle-types.repository';

@Injectable()
export class VehicleTypesService {
  constructor(private readonly repository: VehicleTypesRepository) {}

  async list() { return this.repository.list(); }
}
