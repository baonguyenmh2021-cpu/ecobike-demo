import { IsString, Matches } from 'class-validator';

export class PayDebtDto {
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/)
  amount!: string;

  @IsString()
  @Matches(/^(CASH|BANK)$/)
  cashAccount!: 'CASH' | 'BANK';
}
