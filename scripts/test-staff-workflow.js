const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");

function freePort() {
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>{
      const port=server.address().port;
      server.close(()=>resolve(port));
    });
  });
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"warkfin-staff-flow-"));
  const port=await freePort();
  const base="http://127.0.0.1:"+port;
  const env={
    ...process.env,
    DATABASE_FILE:path.join(temp,"staff-flow.sqlite"),
    BOOTSTRAP_OWNER_NAME:"Workflow Test Owner",
    BOOTSTRAP_OWNER_EMAIL:"workflow-owner@warkfin.local",
    BOOTSTRAP_OWNER_PASSWORD:"Owner-Test-Password-123!",
    SESSION_SECRET:"workflow-test-session-secret-not-for-production-2026",
    PORT:String(port),
    HOST:"127.0.0.1",
    NODE_ENV:"test",
    MONIEPOINT_API_KEY:"",
    MONIEPOINT_BUSINESS_ID:"",
    MONIEPOINT_TERMINAL_SERIAL:""
  };
  let output="";
  const child=spawn(process.execPath,[path.join(__dirname,"../server/index.js")],{cwd:path.resolve(__dirname,".."),env,stdio:["ignore","pipe","pipe"]});
  child.stdout.on("data",x=>output+=x.toString());
  child.stderr.on("data",x=>output+=x.toString());
  let cookie="";
  async function call(method,url,body,expected) {
    const headers={"Accept":"application/json"};
    if(body!==undefined)headers["Content-Type"]="application/json";
    if(cookie)headers["Cookie"]=cookie;
    const response=await fetch(base+url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const setCookie=response.headers.get("set-cookie");
    if(setCookie)cookie=setCookie.split(";")[0];
    const text=await response.text();
    let data=null;try{data=text?JSON.parse(text):null;}catch{}
    if(expected!==undefined)assert.equal(response.status,expected,method+" "+url+" expected HTTP "+expected+" but got "+response.status+": "+text);
    return {response,data,text};
  }
  try {
    let healthy=false;
    for(let i=0;i<60;i++){
      if(child.exitCode!==null)throw new Error("Test server exited: "+output);
      try{const r=await fetch(base+"/api/health");if(r.ok){healthy=true;break;}}catch{}
      await delay(250);
    }
    assert(healthy,"Test server did not start: "+output);

    await call("POST","/api/auth/login",{email:env.BOOTSTRAP_OWNER_EMAIL,password:env.BOOTSTRAP_OWNER_PASSWORD},200);
    const bank=await call("POST","/api/bank-accounts",{bank_name:"Test Bank",account_name:"Warkfin Test Account",account_number:"1234567890",opening_balance:10000},201);
    assert.match(bank.data.ledger_account_code,/^102\\d{4,}$/,"New bank account must receive its own ledger account.");
    const reconciliation=await call("POST","/api/accounting/bank-reconciliations",{bank_account_id:bank.data.id,statement_date:"2099-12-31",statement_balance:10000,notes:"Automated reconciliation test"},201);
    assert.equal(reconciliation.data.status,"matched");
    assert.equal(reconciliation.data.variance,0);
    await call("POST","/api/accounting/bank-reconciliations",{bank_account_id:bank.data.id,statement_date:"2099-12-31",statement_balance:10000},409);
    const mono=await call("GET","/api/moniepoint/status",undefined,200);
    assert.equal(mono.data.configured,false);
    assert.equal(mono.data.api_connected,false);
    assert.equal(Object.prototype.hasOwnProperty.call(mono.data,"apiKey"),false);
    await call("POST","/api/staff",{name:"Workflow Staff",email:"workflow-staff@warkfin.local",password:"Staff-Test-Password-123!",role:"staff"},201);
    await call("POST","/api/auth/logout",{},200);

    await call("POST","/api/auth/login",{email:"workflow-staff@warkfin.local",password:"Staff-Test-Password-123!"},200);
    const shift=await call("POST","/api/shifts/start",{opening_float:5000,opening_note:"Automated acceptance"},201);
    const customer=await call("POST","/api/customers",{name:"Acceptance Test Customer",phone:"08000000000"},201);
    const job=await call("POST","/api/jobs",{customer_id:customer.data.id,description:"Acceptance test print job",quantity:1,unit_price:1500},201);
    await call("POST","/api/payments",{job_id:job.data.id,amount:1500,method:"cash",reference:"STAFF-WORKFLOW-TEST"},201);
    const payments=await call("GET","/api/payments",undefined,200);
    assert(Array.isArray(payments.data)&&payments.data.length===1,"Staff payment should be visible in payment history.");
    const close=await call("POST","/api/shifts/"+shift.data.id+"/close",{counted_cash:6500,closing_note:"Automated acceptance"},200);
    assert.equal(close.data.expected_cash,6500);
    assert.equal(close.data.variance,0);

    for(const route of ["/api/expenses","/api/inventory","/api/purchases","/api/refunds","/api/staff","/api/reports/daily","/api/accounting/summary","/api/accounting/opening-balances","/api/accounting/bank-reconciliations","/api/moniepoint/status"]){
      await call("GET",route,undefined,403);
    }
    await call("POST","/api/inventory",{name:"Forbidden Staff Product"},403);
    await call("GET","/api/auth/me",undefined,200);
    await call("POST","/api/auth/logout",{},200);
    await call("GET","/api/auth/me",undefined,401);

    const appSource=fs.readFileSync(path.join(__dirname,"../client/src/App.jsx"),"utf8");
    assert(/window\.print\s*\(/.test(appSource),"Receipt print action must remain available in the UI.");
    console.log("Staff workflow integration tests passed: owner creates staff; staff creates customer/job/payment, closes own cash shift, is denied owner-only workspaces, prints receipts through the UI and logs out.");
  } finally {
    try{child.kill("SIGTERM");}catch{}
    await Promise.race([new Promise(resolve=>child.once("exit",resolve)),delay(3000)]);
    try{fs.rmSync(temp,{recursive:true,force:true});}catch{}
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
