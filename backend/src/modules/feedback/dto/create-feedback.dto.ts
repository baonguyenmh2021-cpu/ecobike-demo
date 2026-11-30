import { IsIn, IsString, Length, Matches } from 'class-validator';

export class CreateFeedbackDto {
  @IsString() @Matches(/^[A-Za-z0-9-]{3,60}$/)
  orderCode!: string;

  @IsIn(['FEEDBACK', 'COMPLAINT'])
  type!: 'FEEDBACK' | 'COMPLAINT';

  @IsString() @Length(10, 4000)
  content!: string;
}
