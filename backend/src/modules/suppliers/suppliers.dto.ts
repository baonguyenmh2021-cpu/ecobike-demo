import { IsIn,IsString,Matches,MaxLength,MinLength } from 'class-validator';
export class SupplierFieldsDto {
  @IsString() @MinLength(1) @MaxLength(60) code!:string;
  @IsString() @MinLength(1) @MaxLength(200) name!:string;
  @IsIn(['ACTIVE','INACTIVE']) status!:'ACTIVE'|'INACTIVE';
}
export class UpdateSupplierDto extends SupplierFieldsDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
