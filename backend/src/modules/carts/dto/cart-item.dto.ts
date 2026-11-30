import { IsInt, IsString, Max, MaxLength, Min, Matches } from 'class-validator';

export class CartItemDto {
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Za-z0-9._-]+$/)
  sku!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class CartQuantityDto {
  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}
