import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateDiscountExceptionDto {
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  draftId!: string;

  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  quoteHash!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(72)
  validHours?: number;
}

export class DecideDiscountExceptionDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedRevision!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(72)
  validHours?: number;
}

export class ConfigureDiscountPolicyDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxAmount?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxPercent?: string | null;

  @IsOptional()
  @IsString()
  expectedMaxAmount?: string | null;

  @IsOptional()
  @IsString()
  expectedMaxPercent?: string | null;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}
