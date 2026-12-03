require('reflect-metadata');const assert=require('node:assert/strict'),{test}=require('node:test');
const {SpecificationsService}=require('../dist/modules/specifications/specifications.service');
const specs=new SpecificationsService();
test('UC26 technical classification matrix accepts applicable draft groups and refuses guessed or incompatible groups',()=>{
 for(const [type,b,e] of [[null,null,null],['BICYCLE',{},null],['E_BICYCLE',{},{}],['E_MOTORBIKE',null,{}]])assert.doesNotThrow(()=>specs.validate(type,b,e));
 for(const [type,b,e] of [[null,{},null],[null,null,{}],['BICYCLE',null,{}],['E_MOTORBIKE',{},null],['UNRECOGNIZED',null,null]])assert.throws(()=>specs.validate(type,b,e),error=>error.getStatus()===400);
});
test('UC26 optional draft values cannot introduce zero dimensions or control characters; explicit no-plate remains valid',()=>{
 assert.doesNotThrow(()=>specs.validate('E_BICYCLE',{wheelSizeIn:'0.50'},{requiresPlate:false,voltage:'48.00'}));
 for(const b of [{wheelSizeIn:'0.00'},{frameMaterial:'Steel\u0000injection'}])assert.throws(()=>specs.validate('BICYCLE',b,null),error=>error.getStatus()===400);
 for(const e of [{voltage:'0'},{capacity:'0.00'},{rangeKm:'0'},{batteryType:'Lithium\nline'}])assert.throws(()=>specs.validate('E_MOTORBIKE',null,e),error=>error.getStatus()===400);
});
