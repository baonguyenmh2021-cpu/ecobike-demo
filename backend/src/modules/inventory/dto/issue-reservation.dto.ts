import { IsOptional, IsString, Matches } from 'class-validator';

export class IssueReservationDto {
  @IsOptional() @IsString() @Matches(/^[1-9]\d*$/)
  vehicleUnitId?: string;
}
