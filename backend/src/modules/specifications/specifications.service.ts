import {BadRequestException,ConflictException,Injectable} from '@nestjs/common';import type {PoolClient} from 'pg';import {BicycleSpecDto,ElectricSpecDto} from './specifications.dto';
@Injectable()
export class SpecificationsService {
 async applyMotorWarranty(client:PoolClient,id:string,months:number|null){await client.query('UPDATE electric_specs SET motor_warranty_months=$2 WHERE product_id=$1',[id,months]);}
 validate(type:string|null,b:BicycleSpecDto|null,e:ElectricSpecDto|null){
  if((!type&&(b||e))||(type==='BICYCLE'&&e)||(type==='E_MOTORBIKE'&&b)|| (type&&!['BICYCLE','E_BICYCLE','E_MOTORBIKE'].includes(type)))throw new BadRequestException('Thông số không khớp loại kỹ thuật.');
  for(const value of [...Object.values(b??{}),...Object.values(e??{})])if(typeof value==='string'&&/[\x00-\x1f\x7f]/.test(value))throw new BadRequestException('Thông số chứa ký tự điều khiển.');
  for(const value of [b?.wheelSizeIn,e?.voltage,e?.capacity,e?.rangeKm])if(value!=null&&!/[1-9]/.test(value))throw new BadRequestException('Thông số kích thước/điện phải lớn hơn 0 khi được cung cấp.');
 }
 async read(client:PoolClient,id:string){const bicycle=(await client.query(`SELECT frame_material AS "frameMaterial",gear_count AS "gearCount",brake_type AS "brakeType",frame_size AS "frameSize",wheel_size_in::text AS "wheelSizeIn" FROM bicycle_specs WHERE product_id=$1`,[id])).rows[0]??null;
 const electric=(await client.query(`SELECT battery_type AS "batteryType",voltage::text AS voltage,capacity::text AS capacity,motor_power AS "motorPower",range_km::text AS "rangeKm",requires_plate AS "requiresPlate" FROM electric_specs WHERE product_id=$1`,[id])).rows[0]??null;return {bicycleSpecs:bicycle,electricSpecs:electric};}
 async replace(client:PoolClient,id:string,b:BicycleSpecDto|null,e:ElectricSpecDto|null){
  if(b)await client.query(`INSERT INTO bicycle_specs(product_id,frame_material,gear_count,brake_type,frame_size,wheel_size_in) VALUES ($1,$2,$3,$4,$5,$6)
   ON CONFLICT(product_id) DO UPDATE SET frame_material=EXCLUDED.frame_material,gear_count=EXCLUDED.gear_count,brake_type=EXCLUDED.brake_type,frame_size=EXCLUDED.frame_size,wheel_size_in=EXCLUDED.wheel_size_in`,[id,b.frameMaterial?.trim()||null,b.gearCount??null,b.brakeType?.trim()||null,b.frameSize?.trim()||null,b.wheelSizeIn??null]);
  else await client.query('DELETE FROM bicycle_specs WHERE product_id=$1',[id]);
  if(e)await client.query(`INSERT INTO electric_specs(product_id,battery_type,voltage,capacity,motor_power,range_km,requires_plate) VALUES ($1,$2,$3,$4,$5,$6,$7)
   ON CONFLICT(product_id) DO UPDATE SET battery_type=EXCLUDED.battery_type,voltage=EXCLUDED.voltage,capacity=EXCLUDED.capacity,motor_power=EXCLUDED.motor_power,range_km=EXCLUDED.range_km,requires_plate=EXCLUDED.requires_plate`,[id,e.batteryType?.trim()||null,e.voltage??null,e.capacity??null,e.motorPower??null,e.rangeKm??null,e.requiresPlate??null]);
  else {if((await client.query('SELECT 1 FROM electric_specs WHERE product_id=$1 AND motor_warranty_months IS NOT NULL',[id])).rowCount)throw new ConflictException('Không được bỏ dữ liệu bảo hành động cơ qua sửa kỹ thuật.');await client.query('DELETE FROM electric_specs WHERE product_id=$1',[id]);}
 }
}
