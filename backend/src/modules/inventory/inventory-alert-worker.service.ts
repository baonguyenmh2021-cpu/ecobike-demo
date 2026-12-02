import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

@Injectable()
export class InventoryAlertWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(InventoryAlertWorker.name);
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private stopping = false;
  private cursor = '0';
  constructor(private readonly database: DatabaseService, private readonly transactions: TransactionService,
    private readonly notifications: StockNotificationsService) {}

  onApplicationBootstrap() {
    if (process.env.INVENTORY_ALERT_WORKER_ENABLED === 'true') this.schedule(0);
  }

  private schedule(delay: number) {
    if (this.stopping) return;
    this.timer = setTimeout(() => { this.active = this.run(); }, delay);
    this.timer.unref();
  }

  private async run() {
    let more = false;
    try { more = await this.scanBatch(); }
    catch { this.logger.error('Inventory alert scan failed; next cycle will retry'); }
    finally { this.schedule(more ? 1000 : 60_000); }
  }

  async scanBatch(): Promise<boolean> {
    const products = await this.database.query<{id: string}>('SELECT id FROM products WHERE id>$1 ORDER BY id LIMIT 100', [this.cursor]);
    for (const product of products.rows) {
      if (this.stopping) break;
      await this.transactions.run(async client => {
        await client.query("SET LOCAL lock_timeout='3s'");
        await this.notifications.sync(client, product.id);
      });
      this.cursor = product.id;
    }
    const more = products.rows.length === 100;
    if (!more) this.cursor = '0';
    return more;
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    await this.active;
  }
}
