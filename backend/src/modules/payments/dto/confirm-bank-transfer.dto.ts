import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ConfirmBankTransferDto {
  @IsString() @Matches(/^[1-9]\d{0,15}$/)
  amount!: string;

  @IsString() @Matches(/^[A-Za-z0-9/_-]{6,80}$/)
  bankReference!: string;

  @IsString() @MinLength(10) @MaxLength(500)
  evidenceNote!: string;
}
