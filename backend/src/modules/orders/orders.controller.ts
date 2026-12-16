import { BadRequestException, Body, Controller, Get, Headers, Post, Query } from '@nestjs/common';
import { CartsService } from '../carts/carts.service';
import { OrdersService } from './orders.service';
import { PlaceOrderDto } from './dto/place-order.dto';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService,
    private readonly carts: CartsService) {}

  @Get('quote')
  async quote(@Headers('cookie') cookie: string | undefined,
    @Query('fulfillmentMethod') method: string | undefined) {
    if (method !== 'PICKUP' && method !== 'DELIVERY') {
      throw new BadRequestException('Cách nhận hàng không hợp lệ.');
    }
    const identity = await this.carts.identity(cookie, false);
    return this.orders.quote(identity, method);
  }

  @Post()
  async place(@Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: PlaceOrderDto) {
    const identity = await this.carts.identity(cookie, false);
    this.carts.requireCsrf(identity, csrf);
    return this.orders.place(identity, input, key ?? '');
  }
}
