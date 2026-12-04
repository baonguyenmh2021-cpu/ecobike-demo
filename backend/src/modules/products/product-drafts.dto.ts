import {Type} from 'class-transformer';import {IsBoolean,IsIn,IsInt,IsISO8601,IsObject,IsString,Matches,Max,MaxLength,Min,MinLength,ValidateIf,ValidateNested} from 'class-validator';import {BicycleSpecDto,ElectricSpecDto} from '../specifications/specifications.dto';
export class ProductDraftDto {
 @IsString() @MinLength(1) @MaxLength(80) sku!:string;
 @IsString() @MinLength(1) @MaxLength(255) name!:string;
 @IsIn(['VEHICLE','ACCESSORY']) productKind!:'VEHICLE'|'ACCESSORY';
 @IsString() @Matches(/^[1-9]\d{0,18}$/) categoryId!:string;
 @ValidateIf((_,v)=>v!==null) @IsString() @Matches(/^[1-9]\d{0,18}$/) brandId!:string|null;
 @ValidateIf((_,v)=>v!==null) @IsString() @Matches(/^[1-9]\d{0,18}$/) vehicleTypeId!:string|null;
 @IsString() @MaxLength(10000) description!:string;
 @IsString() @MaxLength(80) color!:string;
 @ValidateIf((_,v)=>v!==null) @IsObject() @ValidateNested() @Type(()=>BicycleSpecDto) bicycleSpecs!:BicycleSpecDto|null;
 @ValidateIf((_,v)=>v!==null) @IsObject() @ValidateNested() @Type(()=>ElectricSpecDto) electricSpecs!:ElectricSpecDto|null;
}
export class DraftVersionDto {@IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;}
export class UpdateProductDraftDto extends ProductDraftDto {
 @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class DraftImageDto extends DraftVersionDto {
 @IsString() @MaxLength(1000) @Matches(/^https:\/\/[^\s]+$/) imageUrl!:string;
 @IsString() @MinLength(1) @MaxLength(255) altText!:string;
 @IsBoolean() isPrimary!:boolean;
}
import {NewWarrantyPolicyDto} from '../warranties/warranty-policies.dto';
export class SubmitProductDraftDto extends DraftVersionDto {
 @IsString() @Matches(/^[1-9]\d{0,15}(\.\d{1,2})?$/) proposedPrice!:string;
 @ValidateIf(o=>o.warrantyPolicyVersion!==undefined) @IsString() @MinLength(1) @MaxLength(40) warrantyPolicyVersion?:string;
 @ValidateIf(o=>o.newWarrantyPolicy!==undefined) @IsObject() @ValidateNested() @Type(()=>NewWarrantyPolicyDto) newWarrantyPolicy?:NewWarrantyPolicyDto;
 @IsString() @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(40) effectiveAt!:string;
 @IsBoolean() imagesMatchSku!:boolean;
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class SubmitPriceChangeDto {
 @IsInt() @Min(1) @Max(2147483644) expectedVersion!:number;
 @IsString() @Matches(/^[1-9]\d{0,15}(\.\d{1,2})?$/) proposedPrice!:string;
 @IsString() @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(40) effectiveAt!:string;
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class SubmitWarrantyChangeDto {
 @IsInt() @Min(1) @Max(2147483644) expectedVersion!:number;
 @ValidateIf(o=>o.warrantyPolicyVersion!==undefined) @IsString() @MinLength(1) @MaxLength(40) warrantyPolicyVersion?:string;
 @ValidateIf(o=>o.newWarrantyPolicy!==undefined) @IsObject() @ValidateNested() @Type(()=>NewWarrantyPolicyDto) newWarrantyPolicy?:NewWarrantyPolicyDto;
 @IsString() @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(40) effectiveAt!:string;
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
