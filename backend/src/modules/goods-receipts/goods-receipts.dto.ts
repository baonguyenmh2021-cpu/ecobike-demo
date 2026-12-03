import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ReceiptVehicleDto {
  @IsString() @MinLength(1) @MaxLength(100) frameNumber!: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) motorNumber?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) batterySerial?: string;
  @IsIn(['ACCEPTED', 'REJECTED', 'PENDING']) quality!: 'ACCEPTED'|'REJECTED'|'PENDING';
}
export class ReceiptLineDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) purchaseOrderItemId!: string;
  @IsInt() @Min(1) @Max(2147483647) received!: number;
  @IsInt() @Min(0) @Max(2147483647) accepted!: number;
  @IsInt() @Min(0) @Max(2147483647) rejected!: number;
  @IsInt() @Min(0) @Max(2147483647) pending!: number;
  @IsString() @MinLength(5) @MaxLength(1000) note!: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>ReceiptVehicleDto) vehicles!: ReceiptVehicleDto[];
}
export class CreateReceiptDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) purchaseOrderId!: string;
  @IsInt() @Min(1) @Max(2147483646) expectedVersion!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>ReceiptLineDto) lines!: ReceiptLineDto[];
}
class QcVehicleDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) id!:string;
  @IsIn(['ACCEPTED','REJECTED']) quality!:'ACCEPTED'|'REJECTED';
}
export class ResolveReceiptQcDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) itemId!:string;
  @IsInt() @Min(1) @Max(2147483647) expectedPending!:number;
  @IsInt() @Min(0) @Max(2147483647) accepted!:number;
  @IsInt() @Min(0) @Max(2147483647) rejected!:number;
  @IsString() @MinLength(5) @MaxLength(1000) note!:string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>QcVehicleDto) vehicles!:QcVehicleDto[];
}
