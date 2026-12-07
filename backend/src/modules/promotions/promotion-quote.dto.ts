import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class QuoteLineInputDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class PromotionQuoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  code!: string;

  @IsOptional()
  @IsIn(['ONLINE', 'POS'])
  channel?: 'ONLINE' | 'POS';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuoteLineInputDto)
  items?: QuoteLineInputDto[];
}
