import {IsIn,IsString,Matches,MaxLength,MinLength} from 'class-validator';

export class AccountStatusDto {
  @IsIn(['ACTIVE','LOCKED']) status!: 'ACTIVE'|'LOCKED';
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!: string;
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}
