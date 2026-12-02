import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

class PurchaseLineDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) productId!: string;
  @IsInt() @Min(1) @Max(2147483647) quantity!: number;
  @IsString() @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/) unitCost!: string;
}
export class CreatePurchaseOrderDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) supplierId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each: true}) @Type(() => PurchaseLineDto)
  lines!: PurchaseLineDto[];
}
export class SubmitPurchaseOrderDto {
  @IsInt() @Min(1) @Max(2147483647) expectedVersion!: number;
}
export class CancelApprovedPurchaseOrderDto extends SubmitPurchaseOrderDto {
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
