import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
export class CreateShipmentDto {
  @IsIn(['OUTBOUND','INBOUND']) shipmentType!: 'OUTBOUND'|'INBOUND';
  @IsString() @Matches(/^[1-9]\d{0,18}$/) sourceId!:string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) carrierId!:string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,119}$/) trackingCode!:string;
}
export class ShipmentEventDto {
  @IsIn(['PENDING','HANDED_OVER','PARTIALLY_DELIVERED','FAILED']) expectedStatus!:string;
  @IsIn(['HANDED_OVER','PARTIALLY_DELIVERED','DELIVERED','FAILED']) status!:string;
  @IsString() @MaxLength(1000) @Matches(/^https:\/\/[^\s]+$/) proofUrl!:string;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(500) failureReason?:string;
}
