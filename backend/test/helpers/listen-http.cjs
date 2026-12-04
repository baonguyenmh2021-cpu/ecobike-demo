const {randomInt}=require('node:crypto');

// Port 0 can select a WHATWG-blocked HTTP port on Windows (e.g. 6667).
// Choose outside the blocked range; never override fetch's port protection.
// Reference: https://fetch.spec.whatwg.org/#port-blocking
async function listenHttp(app,nextPort=()=>randomInt(20000,65536)){
 let last;
 for(let attempt=0;attempt<32;attempt++){
  const port=nextPort();
  if(!Number.isInteger(port)||port<20000||port>65535)throw new RangeError('HTTP test listener requires port 20000..65535');
  try{return await app.listen(port,'127.0.0.1')}
  catch(error){if(!['EADDRINUSE','EACCES'].includes(error?.code))throw error;last=error}
 }
 throw last;
}
module.exports={listenHttp};
