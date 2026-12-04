import {IsBoolean,IsIn,IsInt,IsString,Max,MaxLength,Min,MinLength} from 'class-validator';
export class PricingDecisionDto {
 @IsInt() @Min(1) @Max(2147483645) expectedVersion!:number;
 @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
 @IsBoolean() imagesReviewed!:boolean;
}
export class ApplyPriceDto {@IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;}
export class RejectUnapprovedDto {
 @IsInt() @Min(1) @Max(2147483645) expectedVersion!:number;
 @IsInt() @Min(1) @Max(2147483646) expectedProductVersion!:number;
 @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
