import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateIf,ValidateNested} from 'class-validator';
export class CountSnapshotDto {
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsString({each:true}) @Matches(/^[1-9]\d{0,18}$/,{each:true}) productIds!:string[];
}
export class RecoveredCountUnitDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) unitId!:string;
 @IsString() @MaxLength(2000) proofUrl!:string;
 @IsString() @MaxLength(1000) reason!:string;
}
export class CountLineDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) productId!:string;
 @IsInt() @Min(1) @Max(2147483646) expectedInventoryVersion!:number;
 @IsInt() @Min(0) @Max(2147483647) countedQty!:number;
 @IsArray() @ArrayMaxSize(2000) @IsString({each:true}) @MaxLength(100,{each:true}) frameNumbers!:string[];
 @IsString() @MaxLength(1000) reason!:string;
 @ValidateIf((_o,v)=>v!==undefined) @IsInt() @Min(0) @Max(2147483647) actualReservedQty?:number;
 @ValidateIf((_o,v)=>v!==undefined) @IsInt() @Min(0) @Max(2147483647) actualQuarantineQty?:number;
 @ValidateIf((_o,v)=>v!==undefined) @IsUUID() surplusProofId?:string;
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @MaxLength(2000) lossProofUrl?:string;
 @ValidateIf((_o,v)=>v!==undefined) @IsArray() @ArrayMaxSize(2000) @ValidateNested({each:true}) @Type(()=>RecoveredCountUnitDto) recoveredUnits?:RecoveredCountUnitDto[];
}
export class CreateCountDto {
 @IsUUID() snapshotId!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>CountLineDto) items!:CountLineDto[];
}
export class SubmitCountDto {
 @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
 @IsString() @MaxLength(1000) reason!:string;
}
export class CountDecisionDto {
 @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
 @IsInt() @Min(1) @Max(2147483646) expectedRequestVersion!:number;
 @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
 @IsString() @MaxLength(1000) reason!:string;
}
export class ApplyCountDto {
 @IsInt() @Min(1) @Max(2147483645) expectedVersion!:number;
 @IsInt() @Min(1) @Max(2147483646) expectedRequestVersion!:number;
 @IsString() @MaxLength(1000) reason!:string;
}
export class SurplusQcProofDto {
 @IsUUID() snapshotId!:string;
 @IsString() @Matches(/^[1-9]\d{0,18}$/) productId!:string;
 @IsInt() @Min(1) @Max(2147483647) surplusQty!:number;
 @IsIn(['RECONCILIATION','OMITTED_RECEIPT']) origin!:'RECONCILIATION'|'OMITTED_RECEIPT';
 @IsIn(['ACCEPTED','PENDING','REJECTED']) quality!:'ACCEPTED'|'PENDING'|'REJECTED';
 @IsIn(['RECEIPT','MOVEMENT','ACCOUNTANT','UNVERIFIED']) costSource!:'RECEIPT'|'MOVEMENT'|'ACCOUNTANT'|'UNVERIFIED';
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^[1-9]\d{0,18}$/) sourceId?:string;
 @IsString() @MaxLength(2000) proofUrl!:string;
 @IsString() @MaxLength(1000) reason!:string;
}
export class ConfirmCountCostDto {
 @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
 @IsString() @Matches(/^[1-9]\d{0,18}$/) productId!:string;
 @IsString() @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/) unitCost!:string;
 @IsString() @MaxLength(2000) proofUrl!:string;
 @IsString() @MaxLength(1000) reason!:string;
}
export class CountRecoveryQcDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) unitId!:string;
 @IsInt() @Min(1) @Max(2147483646) expectedInventoryVersion!:number;
 @IsIn(['ACCEPTED','REJECTED']) quality!:'ACCEPTED'|'REJECTED';
 @IsString() @MaxLength(2000) proofUrl!:string;
 @IsString() @MaxLength(1000) reason!:string;
}
