import {IsInt,IsOptional,IsString,Matches,Max,MaxLength,Min,MinLength} from 'class-validator';
export class NewWarrantyPolicyDto {
 @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/) versionCode!:string;
 @IsInt() @Min(0) @Max(2147483647) vehicleMonths!:number;
 @IsOptional() @IsInt() @Min(0) @Max(2147483647) batteryMonths?:number|null;
 @IsOptional() @IsInt() @Min(0) @Max(2147483647) motorMonths?:number|null;
 @IsString() @MinLength(5) @MaxLength(10000) terms!:string;
 @IsOptional() @IsString() @MaxLength(10000) maintenanceSchedule?:string|null;
}
