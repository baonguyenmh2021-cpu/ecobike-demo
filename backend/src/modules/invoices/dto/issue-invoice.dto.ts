import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export class IssueInvoiceDto {
  @IsString() @Matches(/^[1-9]\d{0,18}$/)
  orderId!: string;

  @IsIn(['ORIGINAL', 'ADJUSTMENT'])
  invoiceType!: 'ORIGINAL' | 'ADJUSTMENT';

  @IsOptional() @IsString() @Matches(/^[1-9]\d{0,18}$/)
  returnRequestId?: string;
}
