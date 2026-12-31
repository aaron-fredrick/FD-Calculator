import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, rm, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../src/io/csv.js";
import { loadBankCatalogue, loadFDOptions, loadConfigurationFromFile } from "../../src/io/data-loader.js";
const root=resolve(fileURLToPath(new URL("../../",import.meta.url)));
test("CSV parser preserves quoted commas, escaped quotes and embedded newlines",()=>{
 const rows=parseCSV('name,notes\r\n"Deposit, monthly","said ""hello"""\r\n"Two\nlines",ok\r\n');
 assert.deepEqual(rows,[{name:"Deposit, monthly",notes:'said "hello"'},{name:"Two\nlines",notes:"ok"}]);
});
test("root data catalogues load canonical banks and bank-specific FD products",async()=>{
 const banks=await loadBankCatalogue(join(root,"data/banks/banks.csv"));
 assert.ok(banks.LK_COMMERCIAL_BANK_OF_CEYLON);
 const options=await loadFDOptions(join(root,"data/fd_options/fd_options.csv"),["LK_COMMERCIAL_BANK_OF_CEYLON"]);
 assert.ok(options.length>0);
 assert.ok(options.every(option=>option.bank_id==="LK_COMMERCIAL_BANK_OF_CEYLON"));
});
test("bank index exposes source status and unrecorded review dates without inventing metadata",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fdcal-source-metadata-"));
 const configPath=join(dir,"scenario.json");
 try{
  await writeFile(configPath,JSON.stringify({
   strategy:"greedy",options_file:join(root,"data/fd_options/fd_options.csv"),
   investment:{start_date:"2026-01-01",end_date:"2026-02-01"},
   accounts:{main:{bank_id:"LK_COMMERCIAL_BANK_OF_CEYLON",balance:30000}}
  }));
  const loaded=await loadConfigurationFromFile(configPath);
  assert.equal(loaded.bankDatasetRegistry.LK_COMMERCIAL_BANK_OF_CEYLON.research_status,"populated_direct");
  assert.equal(loaded.bankDatasetRegistry.LK_COMMERCIAL_BANK_OF_CEYLON.dataset_reviewed_at,"2026-12-28");
  assert.equal(loaded.bankDatasetRegistry.LK_HABIB_BANK.dataset_reviewed_at,"","A bank whose source could not be opened stays unreviewed.");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("age eligibility research ledger preserves incomplete and verified bank rules",async()=>{
 const rows=parseCSV(await readFile(join(root,"data/fd_options/age_eligibility.csv"),"utf8"));
 const peoplesSenior=rows.find(row=>row.bank_id==="LK_PEOPLES_BANK"&&row.product_name==="Parinatha above 60");
 assert.equal(peoplesSenior.research_status,"rate_product_mapping_conflict");assert.equal(peoplesSenior.product_max_amount,"1500000");assert.equal(peoplesSenior.tax_exempt,"true");
 const peoplesMinor=rows.find(row=>row.bank_id==="LK_PEOPLES_BANK"&&row.customer_segment==="minor");
 assert.equal(peoplesMinor.max_age,"18");assert.equal(peoplesMinor.max_age_inclusive,"true");assert.equal(peoplesMinor.guardian_required,"true");
 assert.equal(peoplesMinor.min_amount,"");assert.equal(peoplesMinor.research_status,"eligibility_verified_rate_terms_incomplete");
 const sdbMinor=rows.find(row=>row.bank_id==="LK_SANASA_DEVELOPMENT_BANK"&&row.customer_segment==="minor");
 assert.equal(sdbMinor.max_age,"18");assert.equal(sdbMinor.max_age_inclusive,"false");assert.equal(sdbMinor.guardian_required,"true");assert.equal(sdbMinor.research_status,"verified_in_catalogue");
});

test("bank data loader preserves verified age-segment product boundaries",async()=>{
 const index=join(root,"data/fd_options/fd_options.csv");
 const peoples=await loadFDOptions(index,["LK_PEOPLES_BANK"]);
 const sey=await loadFDOptions(index,["LK_SEYLAN_BANK"]);
 const sdb=await loadFDOptions(index,["LK_SANASA_DEVELOPMENT_BANK"]);
 const rdb=await loadFDOptions(index,["LK_PRADESHIYA_SANWARDHANA_BANK"]);
 const ntb=await loadFDOptions(index,["LK_NATIONS_TRUST_BANK"]);
 const parinatha=peoples.filter(option=>option.customer_segment==="senior");
 assert.equal(parinatha.length,0,"Do not simulate Parinatha while its minimum/cap terms conflict across official pages.");
 assert.equal(ntb.length,18);assert.ok(ntb.every(option=>option.min_amount===50000));
 assert.equal(rdb.length,28);
 assert.equal(rdb.find(option=>option.label.includes("100d")).min_amount,500000);
 assert.equal(rdb.find(option=>option.label.includes("standard 1m")).min_amount,10000);
 const sdbSenior=sdb.filter(option=>option.customer_segment==="senior");
 assert.equal(sdbSenior.length,17);
 assert.ok(sdbSenior.every(option=>option.min_age===55&&option.min_age_inclusive===false&&option.min_amount===10000));
 const sdbMinorOptions=sdb.filter(option=>option.customer_segment==="minor");
 assert.equal(sdbMinorOptions.length,6);
 assert.ok(sdbMinorOptions.every(option=>option.max_age===18&&option.max_age_inclusive===false&&option.guardian_required===true&&option.min_amount===10000));
 const seylanSenior=sey.filter(option=>option.customer_segment==="senior");
 assert.equal(seylanSenior.length,12);
 assert.ok(seylanSenior.every(option=>option.min_age===60&&option.min_age_inclusive===false));
 const seylanMinimum=(period,payout="")=>seylanSenior.find(option=>option.period_str===period&&option.payout_period_str===payout)?.min_amount;
 assert.equal(seylanMinimum("60m"),100000);assert.equal(seylanMinimum("7m"),2000000);assert.equal(seylanMinimum("12m","1m"),25000.01);
 assert.equal(seylanMinimum("12m"),undefined,"Senior terms without a published minimum stay out of the catalogue.");
 assert.equal(sey.filter(option=>option.customer_segment==="minor").length,0,"Seylan Minor FD has no published minimum.");
});

test("special deposit products keep their own age, minimum and online conditions",async()=>{
 const index=join(root,"data/fd_options/fd_options.csv");
 const senior=async bank=>(await loadFDOptions(index,[bank])).filter(option=>option.customer_segment==="senior");
 for(const [bank,age,inclusive,minimum] of [["LK_SAMPATH_BANK",55,false,100000],["LK_HDFC_BANK",60,false,25000],["LK_BANK_OF_CEYLON",60,false,10000],["LK_HATTON_NATIONAL_BANK",55,true,200000],["LK_STATE_MORTGAGE_AND_INVESTMENT_BANK",60,false,10000]]){
  const options=await senior(bank);assert.ok(options.length>0,bank);
  assert.ok(options.every(option=>option.min_age===age&&option.min_age_inclusive===inclusive&&option.min_amount===minimum),bank);
 }
 for(const bank of ["LK_DFCC_BANK","LK_PAN_ASIA_BANKING_CORPORATION","LK_UNION_BANK_OF_COLOMBO"])assert.equal((await senior(bank)).length,0,bank+" senior terms are incomplete.");
 const commercial=await loadFDOptions(index,["LK_COMMERCIAL_BANK_OF_CEYLON"]);
 const minimum=(period,online)=>commercial.find(option=>option.period_str===period&&option.is_efd===online&&option.payout_type==="cumulative").min_amount;
 assert.deepEqual(["3m","4m","12m","24m","100d"].map(period=>minimum(period,false)),[25000,500000,10000,100000,500000]);
 assert.ok(commercial.filter(option=>option.is_efd).every(option=>option.min_amount===25000));
 const union=await loadFDOptions(index,["LK_UNION_BANK_OF_COLOMBO"]);
 assert.ok(union.some(option=>option.is_efd)&&union.some(option=>!option.is_efd));
 // Seylan pays monthly interest only on deposits over LKR 25,000, so exactly 25,000 must not qualify.
 const seylan=(await loadFDOptions(index,["LK_SEYLAN_BANK"])).filter(option=>option.payout_type==="periodic_interest"&&option.min_amount<100000);
 assert.equal(seylan.length,8);
 assert.ok(seylan.every(option=>!option.canInvest(25000,"2026-01-01","2032-01-01")&&option.canInvest(25000.01,"2026-01-01","2032-01-01")));
});

test("Greedy CLI executes from JSON config and writes a standalone report",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fdcal-cli-")),configPath=join(dir,"scenario.json"),reportPath=join(dir,"report.html");
 const config={strategy:"greedy",options_file:join(root,"data/fd_options/fd_options.csv"),investment:{start_date:"2026-01-01",end_date:"2026-04-01"},accounts:{main:{bank_id:"LK_COMMERCIAL_BANK_OF_CEYLON",label:"CLI Test Account",balance:30000,supports_efd:true}},consolidation_account_id:"main",inflows:[],outflows:[],transfer_fees:{default_inter_bank_fee:30,same_bank_fee:0},compound:false,ait_enabled:true,actual_leap_year:true,report_output_file:reportPath,show_timeline:true,show_ledger:true};
 try{
  await writeFile(configPath,JSON.stringify(config,null,2));
  const run=spawnSync(process.execPath,[join(root,"src/cli/fd-cal.js"),"--config",configPath],{cwd:root,encoding:"utf8",timeout:30000});
  assert.equal(run.status,0,run.stderr||run.stdout);
  assert.match(run.stdout,/MULTI-BANK FIXED DEPOSIT INVESTMENT CALCULATOR/);
  assert.match(run.stdout,/Start date:\s+2026-01-01/);
  assert.match(run.stdout,/Net Interest/);
  assert.match(run.stdout,/GRAND SUMMARY/);
  assert.match(run.stdout,/BOOKING LEDGER -- ALL FD CONTRACTS/);
  assert.match(run.stdout,/Report saved:/);
  const html=await readFile(reportPath,"utf8");
  assert.match(html,/Full event ledger/);assert.match(html,/Portfolio outcome/);
  assert.match(html,/class="sidebar"/);assert.match(html,/class="equation-panel"/);
  assert.match(html,/id="account-chart"/);assert.match(html,/id="cashflow-chart"/);
  assert.match(html,/id="maturity-chart"/);assert.match(html,/id="returns-chart"/);
  assert.match(html,/prefers-reduced-motion/);assert.match(html,/event-day-start/);assert.match(html,/<details class="decision"(?:\s|>)/);assert.match(html,/transfer-instruction/);assert.match(html,/booking-instruction/);assert.match(html,/Gross interest/);assert.match(html,/#55c99a/);assert.match(html,/#ef7777/);assert.match(html,/#e9ad58/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("Absolute+ CLI accepts configured and command-line search settings",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fdcal-absolute-plus-")),configPath=join(dir,"scenario.json"),reportPath=join(dir,"absolute-plus-report.html");
 const config={strategy:"gaml",gaml_settings:{beam_width:8,max_local_branches:4,max_decisions:20},options_file:join(root,"data/fd_options/fd_options.csv"),investment:{start_date:"2026-01-01",end_date:"2026-02-01"},accounts:{main:{bank_id:"LK_COMMERCIAL_BANK_OF_CEYLON",label:"Absolute+ Test Account",balance:30000,supports_efd:true}},consolidation_account_id:"main",inflows:[],outflows:[],transfer_fees:{default_inter_bank_fee:30,same_bank_fee:0},compound:false,ait_enabled:true,actual_leap_year:true,report_output_file:reportPath,show_timeline:false,show_ledger:false};
 try{
  await writeFile(configPath,JSON.stringify(config,null,2));
  const run=spawnSync(process.execPath,[join(root,"src/cli/fd-cal.js"),"--config",configPath,"--strategy","absolute-r-plus","--beam-width","4","--max-local-branches","2"],{cwd:root,encoding:"utf8",timeout:30000});
  assert.equal(run.status,0,run.stderr||run.stdout);
  assert.match(run.stdout,/PLAN QUALITY/);assert.match(run.stdout,/No plan can end with more/);
  assert.ok(run.stdout.includes("Absolute R+ settings         : beam 4, local width 2, state cap 20"));
  const html=await readFile(reportPath,"utf8");
  assert.match(html,/Portfolio outcome/);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("GSS CLI runs with configured and command-line recursion thresholds",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fdcal-gss-")),configPath=join(dir,"scenario.json"),reportPath=join(dir,"gss-report.html");
 const config={strategy:"gss",gss_settings:{small_period_days:30},options_file:join(root,"data/fd_options/fd_options.csv"),investment:{start_date:"2026-01-01",end_date:"2026-04-01"},accounts:{main:{bank_id:"LK_COMMERCIAL_BANK_OF_CEYLON",label:"GSS Test Account",balance:30000,supports_efd:true}},consolidation_account_id:"main",inflows:[],outflows:[],transfer_fees:{default_inter_bank_fee:30,same_bank_fee:0},compound:false,ait_enabled:true,actual_leap_year:true,report_output_file:reportPath,show_timeline:false,show_ledger:false};
 try{
  await writeFile(configPath,JSON.stringify(config,null,2));
  const run=spawnSync(process.execPath,[join(root,"src/cli/fd-cal.js"),"--config",configPath,"--small-period-days","15"],{cwd:root,encoding:"utf8",timeout:30000});
  assert.equal(run.status,0,run.stderr||run.stdout);
  assert.match(run.stdout,/GSS DIAGNOSTICS/);
  assert.match(run.stdout,/Small-period threshold\s+: 15 days/);
  const html=await readFile(reportPath,"utf8");
  assert.match(html,/Portfolio outcome/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("CLI runs goal and continuous configurations",async()=>{
 for(const [simulation,heading] of [[{mode:"goal",goal:{target:520000}},/GOAL OUTCOME/],[{mode:"continuous",continuous:{projection:"2y"}},/CONTINUOUS PLAN/]]){
  const dir=await mkdtemp(join(tmpdir(),"fdcal-cli-planned-")),configPath=join(dir,"scenario.json"),reportPath=join(dir,"report.html");
  try{
   await writeFile(configPath,JSON.stringify({
    strategy:"gss",simulation,options_file:join(root,"data/fd_options/fd_options.csv"),report_output_file:reportPath,
    investment:{start_date:"2027-01-04"},accounts:{main:{bank_id:"LK_COMMERCIAL_BANK_OF_CEYLON",balance:500000}}
   }));
   const run=spawnSync(process.execPath,[join(root,"src/cli/fd-cal.js"),"--config",configPath],{cwd:root,encoding:"utf8",timeout:30000});
   assert.equal(run.status,0,run.stderr);
   assert.match(run.stdout,heading);
   assert.match(await readFile(reportPath,"utf8"),/Goal reached|Best repeating pattern/);
  }finally{await rm(dir,{recursive:true,force:true});}
 }
});
