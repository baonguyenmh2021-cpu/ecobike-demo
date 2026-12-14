import {IsInt,IsString,Matches,Max,MaxLength,Min,MinLength} from 'class-validator';
export class ConfirmPurchaseClosureDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedSnapshot!:string;
  @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
  @IsString() @MinLength(5) @MaxLength(160) reference!:string;
  @IsString() @MaxLength(1000) evidenceUrl!:string;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
export class ClosePurchaseDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedSnapshot!:string;
  @IsInt() @Min(1) @Max(2147483646) expectedVersion!:number;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) confirmationId!:string;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
