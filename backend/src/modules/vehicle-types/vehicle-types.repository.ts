import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface VehicleTypeRow { id: string; code: string; name: string }

@Injectable()
export class VehicleTypesRepository {
  constructor(private readonly database: DatabaseService) {}

  async list(): Promise<VehicleTypeRow[]> {
    const result = await this.database.query<VehicleTypeRow>(`
      SELECT id,code,name FROM vehicle_types ORDER BY name ASC,id ASC
    `);
    return result.rows;
  }
}
