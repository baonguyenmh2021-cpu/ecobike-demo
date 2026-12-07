import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class PromotionFieldsDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  code!: string;

  @IsIn(['PERCENTAGE', 'FIXED'])
  discountType!: 'PERCENTAGE' | 'FIXED';

  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  discountValue!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(64)
  startDate!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(64)
  endDate!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  minOrder?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxDiscount?: string | null;

  @IsIn(['ALL', 'ONLINE', 'POS'])
  channelScope!: 'ALL' | 'ONLINE' | 'POS';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  maxUses?: number | null;

  @IsBoolean()
  stackable!: boolean;

  @IsIn(['ALL', 'SKU'])
  scopeType!: 'ALL' | 'SKU';

  @IsBoolean()
  isPublic!: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  productIds?: string[];
}

export class UpdatePromotionDto extends PromotionFieldsDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedRevision!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class PromotionTransitionDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedRevision!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}
