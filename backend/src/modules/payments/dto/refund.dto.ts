import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateRefundDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/)
  paymentId!: string;

  @IsString() @Matches(/^[1-9]\d{0,15}$/)
  amount!: string;

  @IsOptional() @IsString() @Matches(/^[1-9]\d{0,18}$/)
  returnRequestId?: string;

  @IsString() @MinLength(10) @MaxLength(500)
  reason!: string;
}

export class SettleRefundDto {
  @IsIn(['SUCCESS', 'FAILED'])
  status!: 'SUCCESS' | 'FAILED';

  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9/_-]{6,80}$/)
  bankReference?: string;

  @IsString() @MinLength(10) @MaxLength(500)
  evidenceNote!: string;
}
