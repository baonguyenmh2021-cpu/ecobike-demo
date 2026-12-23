import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface CatalogFilters {
  page: number; limit: number; q: string | null; categoryId: string | null;
  vehicleTypeId: string | null; brandId: string | null;
  minPrice: string | null; maxPrice: string | null; sort: string;
}

@Injectable()
export class ProductsService {
  constructor(private readonly database: DatabaseService) {}

  async list(filters: CatalogFilters) {
    const result = await this.database.query<{ page: { items: unknown[]; meta: unknown } }>(
      `WITH source AS MATERIALIZED (SELECT ecobike_catalog_page($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL)::jsonb AS page)
       SELECT page || jsonb_build_object('items',COALESCE((SELECT jsonb_agg(
         item || jsonb_build_object('list_price_exact',item->>'list_price',
           'available_quantity',CASE WHEN inventory.available_quantity >= 0 THEN inventory.available_quantity ELSE NULL END,
           'primary_image_url',
           CASE WHEN EXISTS(SELECT 1 FROM product_images pi WHERE pi.product_id=(item->>'id')::bigint
             AND pi.is_primary AND pi.storage_key LIKE 'reference:%') THEN NULL ELSE item->'primary_image_url' END)
         ORDER BY ordinal) FROM jsonb_array_elements(page->'items') WITH ORDINALITY AS entries(item,ordinal)
         LEFT JOIN v_inventory inventory ON inventory.product_id=(item->>'id')::bigint),
       '[]'::jsonb)) AS page FROM source`,
      [filters.page, filters.limit, filters.q, filters.categoryId, filters.vehicleTypeId,
        filters.brandId, filters.minPrice, filters.maxPrice, filters.sort],
    );
    return result.rows[0].page;
  }

  async detail(sku: string) {
    const result = await this.database.query<{ data: Record<string, unknown> }>(`
      SELECT jsonb_build_object(
        'id', v.id, 'sku', v.sku, 'name', v.name, 'productKind', v.product_kind,
        'categoryId', v.category_id, 'categoryName', c.name,
        'brandId', v.brand_id, 'brandName', b.name,
        'vehicleTypeId', v.vehicle_type_id, 'vehicleTypeName', t.name,
        'listPrice', v.list_price, 'listPriceExact',v.list_price::text,'description', v.description, 'color', v.color,
        'stockStatus', v.stock_status,
        'availableQuantity', CASE WHEN inventory.available_quantity >= 0 THEN inventory.available_quantity ELSE NULL END,
        'canAddToCart', v.stock_status IN ('IN_STOCK','LOW_STOCK'),
        'warrantyMonths', p.warranty_months,
        'batteryWarrantyMonths', p.battery_warranty_months,
        'warrantyPolicyVersion', p.warranty_policy_version,
        'bicycleSpecs', CASE WHEN bs.product_id IS NULL THEN NULL ELSE jsonb_build_object(
          'frameMaterial',bs.frame_material,'gearCount',bs.gear_count,'brakeType',bs.brake_type,
          'frameSize',bs.frame_size,'wheelSizeIn',bs.wheel_size_in) END,
        'electricSpecs', CASE WHEN es.product_id IS NULL THEN NULL ELSE jsonb_build_object(
          'batteryType',es.battery_type,'voltage',es.voltage,'capacity',es.capacity,
          'motorPower',es.motor_power,'rangeKm',es.range_km,'requiresPlate',es.requires_plate,
          'motorWarrantyMonths',es.motor_warranty_months) END,
        'images', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'url',pi.image_url,'alt',COALESCE(pi.alt_text,v.name),'isPrimary',pi.is_primary)
          ORDER BY pi.is_primary DESC,pi.sort_order,pi.id)
          FROM product_images pi WHERE pi.product_id=v.id AND pi.storage_key NOT LIKE 'reference:%'),'[]'::jsonb),
        'promotionPreview', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'code',pr.code,'discountType',pr.discount_type,'discountValue',pr.discount_value,
          'discountValueExact',pr.discount_value::text,'minOrderExact',pr.min_order::text,
          'maxDiscountExact',pr.max_discount::text,
          'minOrder',pr.min_order,'maxDiscount',pr.max_discount,'endsAt',pr.end_date)
          ORDER BY pr.end_date,pr.id)
          FROM promotions pr WHERE pr.is_public AND pr.status='ACTIVE'
            AND now() BETWEEN pr.start_date AND pr.end_date
            AND pr.channel_scope IN ('ALL','ONLINE')
            AND (pr.scope_type='ALL' OR (pr.scope_type='SKU' AND EXISTS (
              SELECT 1 FROM promotion_products pp WHERE pp.promotion_id=pr.id AND pp.product_id=v.id)))
            AND (pr.max_uses IS NULL OR (SELECT count(*) FROM orders o
              WHERE o.promotion_id=pr.id AND o.status NOT IN ('DRAFT','CANCELED'))<pr.max_uses)
        ),'[]'::jsonb)
      ) AS data
      FROM v_public_catalog v
      JOIN products p ON p.id=v.id
      LEFT JOIN v_inventory inventory ON inventory.product_id=v.id
      JOIN product_categories c ON c.id=v.category_id
      LEFT JOIN brands b ON b.id=v.brand_id
      LEFT JOIN vehicle_types t ON t.id=v.vehicle_type_id
      LEFT JOIN bicycle_specs bs ON bs.product_id=v.id
      LEFT JOIN electric_specs es ON es.product_id=v.id
      WHERE v.sku=$1
    `, [sku]);
    if (!result.rows[0]) throw new NotFoundException();
    return { data: result.rows[0].data };
  }
}
