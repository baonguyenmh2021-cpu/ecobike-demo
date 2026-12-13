require('reflect-metadata');
const assert=require('node:assert/strict'),{test}=require('node:test');
const {ProductsController}=require('../dist/modules/products/products.controller');
test('UC05 price filters compare decimal cents before querying, including adjacent maximum values',()=>{
  const calls=[],controller=new ProductsController({list:value=>{calls.push(value);return value;}});
  for(const [minPrice,maxPrice] of [['9999999999999999.99','9999999999999999.98'],['9007199254740992.02','9007199254740992.01'],['0.01','0']]){
    assert.throws(()=>controller.catalog({minPrice,maxPrice}),e=>e.getStatus()===400);assert.equal(calls.length,0);
  }
  const result=controller.catalog({minPrice:'9999999999999999.98',maxPrice:'9999999999999999.99'});assert.equal(result.minPrice,'9999999999999999.98');assert.equal(result.maxPrice,'9999999999999999.99');
  assert.equal(controller.search({minPrice:'0001.2',maxPrice:'1.20'}).minPrice,'0001.2');
  for(const minPrice of ['1e4','-1','1.001','10000000000000000','NaN',' 1','']){
    if(minPrice==='')assert.equal(controller.catalog({minPrice}).minPrice,null);
    else assert.throws(()=>controller.catalog({minPrice}),e=>e.getStatus()===400);
  }
});
