import {IsEmail,IsString,Matches,MaxLength,MinLength} from 'class-validator';
export class StaffAccountDto {
 @IsString() @Matches(/^[A-Za-z][A-Za-z0-9_]{2,39}$/) username!:string;
 @IsEmail() @MaxLength(254) email!:string;
 @IsString() @Matches(/^[1-9]\d{0,18}$/) roleId!:string;
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRoleRevision!:string;
 @IsString() @MinLength(1) @MaxLength(50) employeeCode!:string;
 @IsString() @MaxLength(80) department!:string;
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
