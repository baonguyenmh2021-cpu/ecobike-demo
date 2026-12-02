import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class ReconcileTransactionDto {
  @IsIn(['PAYMENT', 'REFUND'])
  sourceType!: 'PAYMENT' | 'REFUND';

  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  sourceId!: string;

  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_-]{1,49}$/)
  gateway!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodDate!: string;

  @IsString()
  @MaxLength(150)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._\/-]{2,149}$/)
  externalReference!: string;

  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/)
  gatewayAmount!: string;

  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/)
  gatewayFee?: string;
}
