import { BadRequestException, Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ProductsService } from './products.service';

function positiveInteger(value: string | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max) throw new BadRequestException();
  return Number(value);
}

function optionalId(value: string | undefined): string | null {
  if (value === undefined || value === '') return null;
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) throw new BadRequestException();
  return value;
}

function price(value: string | undefined): string | null {
  if (value === undefined || value === '') return null;
  if (!/^\d{1,16}(\.\d{1,2})?$/.test(value)) throw new BadRequestException();
  return value;
}

// Both operands have already passed the decimal(18,2) text validation.
function priceCents(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  private list(query: Record<string, string | undefined>) {
    const minPrice = price(query.minPrice);
    const maxPrice = price(query.maxPrice);
    if (minPrice !== null && maxPrice !== null && priceCents(minPrice) > priceCents(maxPrice)) {
      throw new BadRequestException();
    }
    const sort = query.sort ?? 'newest';
    if (!['newest', 'price_asc', 'price_desc', 'name_asc'].includes(sort)) throw new BadRequestException();
    const q = query.q?.trim() || null;
    if (q && q.length > 120) throw new BadRequestException();
    return this.products.list({
      page: positiveInteger(query.page, 1, 100000),
      limit: positiveInteger(query.limit, 12, 100),
      q,
      categoryId: optionalId(query.categoryId),
      vehicleTypeId: optionalId(query.vehicleTypeId),
      brandId: optionalId(query.brandId),
      minPrice, maxPrice, sort,
    });
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  catalog(@Query() query: Record<string, string | undefined>) { return this.list(query); }

  @Get('search')
  @Header('Cache-Control', 'no-store')
  search(@Query() query: Record<string, string | undefined>) { return this.list(query); }

  @Get(':sku')
  @Header('Cache-Control', 'no-store')
  detail(@Param('sku') sku: string) {
    if (!sku || sku.length > 80) throw new BadRequestException();
    return this.products.detail(sku);
  }
}
