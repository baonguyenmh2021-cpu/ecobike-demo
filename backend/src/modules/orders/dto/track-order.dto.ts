import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';

export class RequestTrackingDto {
  @IsString() @Matches(/^[A-Za-z0-9-]{3,60}$/)
  code!: string;

  @IsEmail() @MaxLength(254)
  email!: string;
}

export class VerifyTrackingDto extends RequestTrackingDto {
  @IsString() @Matches(/^\d{6}$/)
  otp!: string;
}
