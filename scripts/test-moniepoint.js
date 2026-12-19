const assert = require("node:assert/strict");
const { createMoniepointClient, configuration, API_BASE } = require("../server/moniepoint");

(async () => {
  assert.equal(configuration({}).configured,false);
  const calls=[];
  const env={
    MONIEPOINT_API_KEY:"test-secret-not-real",
    MONIEPOINT_ENVIRONMENT:"SANDBOX",
    MONIEPOINT_BUSINESS_ID:"123",
    MONIEPOINT_TERMINAL_SERIAL:"TEST-TERMINAL"
  };
  const fetchImpl=async (url,options)=>{
    calls.push({url,options});
    if(url.endsWith("/v1/introspect")) return {
      ok:true,status:200,text:async()=>JSON.stringify({
        authMethod:"API_KEY",environment:"SANDBOX",
        businesses:[{id:123,businessName:"Warkfin ICT Unical"}],
        scopes:["transaction:read","transaction:push","webhook:read"]
      })
    };
    return {ok:true,status:200,text:async()=>JSON.stringify({status:"SUCCESS",merchantReference:"WIC-TEST-1"})};
  };
  const client=createMoniepointClient({env,fetchImpl,timeoutMs:1000});
  const status=await client.introspect();
  assert.equal(status.ok,true);
  assert.equal(status.transaction_read,true);
  assert.equal(status.transaction_push,true);
  assert.equal(status.businesses[0].name,"Warkfin ICT Unical");
  assert.equal(calls[0].url,API_BASE+"/v1/introspect");
  assert.equal(calls[0].options.headers.Authorization,"Bearer test-secret-not-real");
  const outcome=await client.getTransaction("WIC TEST/1");
  assert.equal(outcome.status,"SUCCESS");
  assert(calls.some(x=>x.url===API_BASE+"/v1/transactions/merchants/WIC%20TEST%2F1"));
  const mismatch=createMoniepointClient({
    env:{...env,MONIEPOINT_ENVIRONMENT:"PRODUCTION"},
    fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({authMethod:"API_KEY",environment:"SANDBOX",businesses:[{id:123}],scopes:["transaction:read"]})})
  });
  await assert.rejects(()=>mismatch.introspect(),/environment does not match/i);
  const noScope=createMoniepointClient({
    env,
    fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({authMethod:"API_KEY",environment:"SANDBOX",businesses:[{id:123}],scopes:[]})})
  });
  await assert.rejects(()=>noScope.getTransaction("WIC-1"),/transaction:read scope/i);
  const wrongBusiness=createMoniepointClient({
    env,
    fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({authMethod:"API_KEY",environment:"SANDBOX",businesses:[{id:999}],scopes:["transaction:read"]})})
  });
  await assert.rejects(()=>wrongBusiness.introspect(),/not authorised/i);
  console.log("Moniepoint client tests passed: credentials remain server-side, environment/business/scope checks work, and transaction references are safely encoded.");
})().catch(error=>{console.error(error);process.exitCode=1;});
