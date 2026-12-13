import {ArrayMaxSize,IsArray,IsIn,IsInt,IsString,Matches,Max,MaxLength,Min,MinLength} from 'class-validator';
export class ProposeReceiptDispositionDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/) itemId!:string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedSnapshot!:string;
  @IsIn(['SUPPLIER_RETURN','DISPOSAL']) kind!:'SUPPLIER_RETURN'|'DISPOSAL';
  @IsInt() @Min(1) @Max(2147483647) quantity!:number;
  @IsArray() @ArrayMaxSize(200) @IsString({each:true}) @Matches(/^[1-9]\d{0,18}$/,{each:true}) unitIds!:string[];
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class DecideReceiptDispositionDto {
  @IsInt() @Min(1) @Max(2147483647) expectedVersion!:number;
  @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class ExecuteReceiptDispositionDto {
  @IsString() @MinLength(5) @MaxLength(160) reference!:string;
  @IsString() @MaxLength(1000) evidenceUrl!:string;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class SupersedeReceiptDispositionDto {
  @IsInt() @Min(1) @Max(2147483647) expectedVersion!:number;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
