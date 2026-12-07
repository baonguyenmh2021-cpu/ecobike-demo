import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class PosLineDto {
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class SavePosDraftDto {
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  customerId?: string | null;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PosLineDto)
  items!: PosLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  promotionCode?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  manualDiscountAmount?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class UpdatePosDraftDto extends SavePosDraftDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class PosVehicleAssignmentDto {
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  productId!: string;

  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  vehicleUnitId!: string;
}

export class CompletePosOrderDto {
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  draftId!: string;

  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  quoteHash!: string;

  @IsBoolean()
  paid!: boolean;

  @IsIn(['CASH', 'BANK_TRANSFER'])
  paymentMethod!: 'CASH' | 'BANK_TRANSFER';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankReference?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PosVehicleAssignmentDto)
  vehicleAssignments?: PosVehicleAssignmentDto[];

  @IsOptional()
  @IsBoolean()
  issueInvoice?: boolean;
}
