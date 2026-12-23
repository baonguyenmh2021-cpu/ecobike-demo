import { BadRequestException, Body, Controller, Get, Header, Headers, Param, Post, Query,
  Res } from '@nestjs/common';
import { CartsService } from '../carts/carts.service';
import { OrdersService } from './orders.service';
import { PlaceOrderDto } from './dto/place-order.dto';
import { OrderTrackingService } from './order-tracking.service';
import { RequestTrackingDto, VerifyTrackingDto } from './dto/track-order.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { OrderCancellationService } from './order-cancellation.service';

interface CookieResponse { cookie(name: string, value: string,
  options: Record<string, unknown>): unknown }

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService,
    private readonly carts: CartsService,
    private readonly tracking: OrderTrackingService,
    private readonly cancellations: OrderCancellationService) {}

  @Post(':code/cancel')
  cancel(@Param('code') code: string, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Body() input: CancelOrderDto) {
    return this.cancellations.cancel(code, cookie, csrf, input.reason.trim());
  }

  @Post('tracking/request')
  requestTracking(@Body() input: RequestTrackingDto) {
    return this.tracking.request(input);
  }

  @Post('tracking/verify')
  async verifyTracking(@Body() input: VerifyTrackingDto,
    @Res({ passthrough: true }) response: CookieResponse) {
    const result = await this.tracking.verify(input);
    response.cookie('ecobike_order_access', result.token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' &&
        process.env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax',
      path: '/api', maxAge: 15 * 60 * 1000,
    });
    return { status: result.status };
  }

  @Get(':code/tracking')
  @Header('Cache-Control', 'private, no-store')
  detail(@Param('code') code: string, @Headers('cookie') cookie: string | undefined) {
    return this.tracking.detail(code, cookie);
  }

  @Get('quote')
  async quote(@Headers('cookie') cookie: string | undefined,
    @Query('fulfillmentMethod') method: string | undefined,
    @Query('promotionCode') promotionCode?: string) {
    if (method !== 'PICKUP' && method !== 'DELIVERY') {
      throw new BadRequestException('Cách nhận hàng không hợp lệ.');
    }
    const identity = await this.carts.identity(cookie, false);
    return this.orders.quote(identity, method, promotionCode);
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
