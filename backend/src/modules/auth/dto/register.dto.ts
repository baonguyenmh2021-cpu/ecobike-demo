import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsString() @Matches(/^[A-Za-z][A-Za-z0-9_]{2,39}$/)
  username!: string;

  @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @IsNotEmpty() @MaxLength(150)
  fullName!: string;

  @IsString() @MinLength(8) @MaxLength(64)
  password!: string;

  @IsString() @MinLength(8) @MaxLength(64)
  confirmPassword!: string;
}
