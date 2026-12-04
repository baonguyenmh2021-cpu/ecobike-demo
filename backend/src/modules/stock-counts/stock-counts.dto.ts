import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateNested} from 'class-validator';
export class CountSnapshotDto {
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsString({each:true}) @Matches(/^[1-9]\d{0,18}$/,{each:true}) productIds!:string[];
}
export class CountLineDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) productId!:string;
 @IsInt() @Min(1) @Max(2147483646) expectedInventoryVersion!:number;
 @IsInt() @Min(0) @Max(2147483647) countedQty!:number;
 @IsArray() @ArrayMaxSize(2000) @IsString({each:true}) @MaxLength(100,{each:true}) frameNumbers!:string[];
 @IsString() @MaxLength(1000) reason!:string;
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
