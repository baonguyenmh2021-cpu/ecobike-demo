import {IsIn,IsInt,IsString,Matches,MaxLength,MinLength,Equals} from 'class-validator';
export class StaffActivationDto {
 @IsInt() @Equals(1) expectedVersion!:number;
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class StaffDecisionDto extends StaffActivationDto {
 @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
}
