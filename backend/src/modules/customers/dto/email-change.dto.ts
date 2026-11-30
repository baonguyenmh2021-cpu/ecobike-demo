import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';

export class EmailChangeDto {
  @IsEmail() @MaxLength(254)
  newEmail!: string;
}

export class VerifyEmailChangeDto {
  @IsString() @Matches(/^\d{6}$/)
  code!: string;
}
