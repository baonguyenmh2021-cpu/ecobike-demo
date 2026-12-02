import { IsIn, IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
export class PurchaseDecisionDto {
  @IsInt() @Min(1) @Max(2147483647) expectedVersion!: number;
  @IsIn(['APPROVED','REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @IsString() @MinLength(5) @MaxLength(1000) reason!: string;
}
