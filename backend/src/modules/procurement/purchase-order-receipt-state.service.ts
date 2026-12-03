import { ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
@Injectable()
export class PurchaseOrderReceiptStateService {
  async addReceived(client:PoolClient,lineId:string,quantity:number){
    const changed=await client.query(`UPDATE purchase_order_items SET quantity_received=quantity_received+$2 WHERE id=$1
      AND $2::int>0 AND quantity_ordered::bigint-quantity_received>=$2`,[lineId,quantity]);
    if(changed.rowCount!==1)throw new ConflictException('Lượng còn lại của dòng nhập đã thay đổi.');
  }
  async completeBatch(client:PoolClient,id:string,version:number){
    const partial=(await client.query('SELECT 1 FROM purchase_order_items WHERE purchase_order_id=$1 AND quantity_received<quantity_ordered LIMIT 1',[id])).rowCount;
    const status=partial?'PARTIALLY_RECEIVED':'RECEIVED';
    const changed=await client.query(`UPDATE purchase_orders SET status=$2,version=version+1 WHERE id=$1 AND version=$3
      AND version<2147483647 AND status IN ('SENT','PARTIALLY_RECEIVED') AND approved_at IS NOT NULL`,[id,status,version]);
    if(changed.rowCount!==1)throw new ConflictException('Đơn nhập đã thay đổi.');
    return status;
  }
}
