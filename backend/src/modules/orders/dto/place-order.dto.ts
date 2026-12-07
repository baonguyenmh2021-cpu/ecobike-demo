import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class PlaceOrderDto {
  @IsString() @Length(2, 150)
  receiverName!: string;

  @IsString() @Matches(/^[0-9+(). -]{8,25}$/)
  receiverPhone!: string;

  @IsEmail() @MaxLength(254)
  receiverEmail!: string;

  @IsIn(['PICKUP', 'DELIVERY'])
  fulfillmentMethod!: 'PICKUP' | 'DELIVERY';

  @IsOptional() @IsString() @MaxLength(1000)
  shippingAddress?: string;

  @IsString() @Matches(/^[a-f0-9]{64}$/)
  quoteHash!: string;

  @IsIn(['PAY_AT_PICKUP', 'COD', 'BANK_TRANSFER'])
  paymentPreference!: 'PAY_AT_PICKUP' | 'COD' | 'BANK_TRANSFER';

  @IsOptional() @IsString() @MaxLength(80)
  promotionCode?: string;
}
