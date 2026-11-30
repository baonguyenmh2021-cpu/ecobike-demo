import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(256)
  currentPassword!: string;

  @IsString() @IsNotEmpty() @MaxLength(256)
  newPassword!: string;

  @IsString() @IsNotEmpty() @MaxLength(256)
  confirmPassword!: string;
}
