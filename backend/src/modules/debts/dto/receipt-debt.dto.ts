import { IsISO8601, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
export class ReceiptDebtDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedSnapshot!:string;
  @ValidateIf((_,value)=>value!==null) @IsString() @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/) expectedDebtTotal!:string|null;
  @IsString() @MinLength(5) @MaxLength(160) reference!:string;
  @IsString() @MaxLength(1000) @Matches(/^https:\/\/[^\s]+$/) evidenceUrl!:string;
  @ValidateIf((_,value)=>value!==null) @IsString() @IsISO8601({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) dueAt!:string|null;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
