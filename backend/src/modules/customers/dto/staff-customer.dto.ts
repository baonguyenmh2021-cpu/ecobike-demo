import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength, ValidateIf,
  MinLength } from 'class-validator';

export class CreateStaffCustomerDto {
  @IsString() @IsNotEmpty() @MaxLength(150)
  fullName!: string;

  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsString() @Matches(/^\+?[0-9 ]{9,20}$/)
  phone?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsEmail() @MaxLength(254)
  email?: string;

  @IsString() @MinLength(10) @MaxLength(500)
  reason!: string;
}

export class UpdateStaffCustomerDto extends CreateStaffCustomerDto {}
