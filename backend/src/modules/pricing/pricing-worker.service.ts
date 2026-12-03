import {Injectable,Logger,OnApplicationBootstrap,OnModuleDestroy} from '@nestjs/common';
import {PricingService} from './pricing.service';
@Injectable()
export class PricingWorker implements OnApplicationBootstrap,OnModuleDestroy {
 private readonly logger=new Logger(PricingWorker.name);private timer?:ReturnType<typeof setTimeout>;private active?:Promise<void>;private stopping=false;
 constructor(private readonly pricing:PricingService){}
 onApplicationBootstrap(){if(process.env.PRICING_WORKER_ENABLED==='true')this.schedule(0);}
 private schedule(delay:number){if(this.stopping)return;this.timer=setTimeout(()=>{this.active=this.run()},delay);this.timer.unref();}
 private async run(){let more=false;try{const result=await this.pricing.scanDue();more=result.more;if(result.failed)this.logger.warn('Scheduled activation refused; source checks or transaction require review/retry.');}catch{this.logger.error('Scheduled activation scan failed; next cycle will retry.');}finally{this.schedule(more?1000:30_000)}}
 async onModuleDestroy(){this.stopping=true;if(this.timer)clearTimeout(this.timer);await this.active;}
}
