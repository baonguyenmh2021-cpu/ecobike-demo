import {IsBoolean,IsInt,IsOptional,IsString,Matches,Max,MaxLength,Min} from 'class-validator';
export class BicycleSpecDto {
 @IsOptional() @IsString() @MaxLength(120) frameMaterial?:string|null;
 @IsOptional() @IsInt() @Min(1) @Max(2147483647) gearCount?:number|null;
 @IsOptional() @IsString() @MaxLength(100) brakeType?:string|null;
 @IsOptional() @IsString() @MaxLength(40) frameSize?:string|null;
 @IsOptional() @IsString() @Matches(/^(0|[1-9]\d{0,3})(\.\d{1,2})?$/) wheelSizeIn?:string|null;
}
export class ElectricSpecDto {
 @IsOptional() @IsString() @MaxLength(100) batteryType?:string|null;
 @IsOptional() @IsString() @Matches(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/) voltage?:string|null;
 @IsOptional() @IsString() @Matches(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/) capacity?:string|null;
 @IsOptional() @IsInt() @Min(1) @Max(2147483647) motorPower?:number|null;
 @IsOptional() @IsString() @Matches(/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/) rangeKm?:string|null;
 @IsOptional() @IsBoolean() requiresPlate?:boolean|null;
}
