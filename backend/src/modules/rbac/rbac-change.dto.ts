import {ArrayMaxSize,IsArray,IsIn,IsInt,IsString,Matches,Max,MaxLength,Min,MinLength} from 'class-validator';
export class RbacProposalDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) roleId!:string;
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsArray() @ArrayMaxSize(256) @IsString({each:true}) permissionIds!:string[];
 @IsArray() @ArrayMaxSize(128) @IsString({each:true}) parentRoleIds!:string[];
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class RbacApplyDto {
 @IsString() @Matches(/^[1-9]\d{0,18}$/) requestId!:string;
 @IsInt() @Min(1) @Max(2147483647) expectedVersion!:number;
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class RbacDecisionDto {
 @IsInt() @Min(1) @Max(2147483647) expectedVersion!:number;
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
