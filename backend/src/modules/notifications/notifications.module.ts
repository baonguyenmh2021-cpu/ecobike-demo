import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { NotificationsService } from './notifications.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { SmtpMailService } from './smtp-mail.service';

@Module({
  imports: [DatabaseModule],
  providers: [NotificationsService, SmtpMailService, NotificationDeliveryService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
