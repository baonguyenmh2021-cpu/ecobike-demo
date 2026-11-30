import { Injectable } from '@nestjs/common';
import { CategoriesRepository } from './categories.repository';

export interface CategoryNode {
  id: string;
  name: string;
  parentId: string | null;
  children: CategoryNode[];
}

@Injectable()
export class CategoriesService {
  constructor(private readonly repository: CategoriesRepository) {}

  async tree(): Promise<CategoryNode[]> {
    const rows = await this.repository.list();
    const nodes = new Map<string, CategoryNode>(rows.map((row) => [row.id, {
      id: row.id, name: row.name, parentId: row.parent_id, children: [],
    }]));
    const roots: CategoryNode[] = [];
    for (const row of rows) {
      const node = nodes.get(row.id)!;
      if (!row.parent_id) {
        roots.push(node);
      } else {
        const parent = nodes.get(row.parent_id);
        if (!parent) throw new Error('Category tree has a missing parent');
        parent.children.push(node);
      }
    }
    const visited = new Set<string>();
    const visit = (node: CategoryNode): void => {
      if (visited.has(node.id)) throw new Error('Category tree contains a cycle');
      visited.add(node.id);
      node.children.forEach(visit);
    };
    roots.forEach(visit);
    if (visited.size !== nodes.size) {
      throw new Error('Category tree contains unreachable nodes');
    }
    return roots;
  }
}
