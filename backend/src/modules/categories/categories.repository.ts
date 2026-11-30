import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface CategoryRow {
  id: string;
  name: string;
  parent_id: string | null;
}

@Injectable()
export class CategoriesRepository {
  constructor(private readonly database: DatabaseService) {}

  async list(): Promise<CategoryRow[]> {
    const result = await this.database.query<CategoryRow>(`
      SELECT id,name,parent_id
      FROM product_categories
      ORDER BY name ASC,id ASC
    `);
    return result.rows;
  }
}
