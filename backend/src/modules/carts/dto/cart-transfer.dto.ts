import {ArrayMaxSize,ArrayMinSize,IsArray,IsString,Matches,ValidateNested} from 'class-validator';
import {Type} from 'class-transformer';
import {CartItemDto} from './cart-item.dto';
export class CartTransferDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedSnapshot!:string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>CartItemDto)
  lines!:CartItemDto[];
}
