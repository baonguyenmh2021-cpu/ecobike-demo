import {IsIn,IsString,Matches,MaxLength,MinLength} from 'class-validator';
export class EmployeeFieldsDto{
 @IsString() @MinLength(1) @MaxLength(50) employeeCode!:string;
 @IsString() @MaxLength(80) department!:string;
 @IsIn(['ACTIVE','INACTIVE']) status!:'ACTIVE'|'INACTIVE';
}
export class CreateEmployeeDto extends EmployeeFieldsDto{
 @IsString() @Matches(/^[1-9]\d{0,18}$/) userId!:string;
}
export class UpdateEmployeeDto extends EmployeeFieldsDto{
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
