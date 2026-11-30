import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface BrandRow { id: string; name: string }

@Injectable()
export class BrandsRepository {
  constructor(private readonly database: DatabaseService) {}

  async active(): Promise<BrandRow[]> {
    const result = await this.database.query<BrandRow>(`
      SELECT id,name FROM brands WHERE status='ACTIVE' ORDER BY name ASC,id ASC
    `);
    return result.rows;
  }
}
