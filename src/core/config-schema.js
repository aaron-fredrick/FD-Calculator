import { parseISODate, parsePeriod } from "./dates.js";
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const bad=(p,m)=>{throw new TypeError(p+": "+m)};
const date=(v,p)=>{if(typeof v!=="string"||!v.trim())bad(p,"expected ISO date or supported keyword");const s=v.trim().toLowerCase();if(["today","start","investment_start","end","investment_end"].includes(s))return;if(/^investment_start\+[1-9][0-9]*[dmy]$/.test(s)){parsePeriod(s.slice(17));return}try{parseISODate(s)}catch{bad(p,"use YYYY-MM-DD, today, start, investment_start, end, investment_end, or investment_start+<period>")}};
export function validateConfigurationShape(x){
 if(!obj(x))bad("$","must be an object");
 const root=["strategy","options_file","fd_eligibility","finance_companies","simulation","investment","accounts","consolidation_account_id","inflows","outflows","transfer_fees","compound","ait_enabled","actual_leap_year","gaml_settings","gaml","greedy_settings","greedy","gss_settings","gss","strategy_settings","show_timeline","show_ledger","show_plots","plot_output_dir","report_output_file"];
 Object.keys(x).forEach(k=>{if(!root.includes(k))bad(k,"unknown property")});
 if(x.strategy!==undefined&&!["absolute","greedy","gaml","gss"].includes(x.strategy))bad("strategy","must be absolute, greedy, gaml or gss");
 if(x.fd_eligibility!==undefined){if(!obj(x.fd_eligibility))bad("fd_eligibility","must be an object");Object.keys(x.fd_eligibility).forEach(k=>{if(!["include_senior","include_minor"].includes(k))bad("fd_eligibility."+k,"unknown property")});for(const k of ["include_senior","include_minor"])if(x.fd_eligibility[k]!==undefined&&typeof x.fd_eligibility[k]!=="boolean")bad("fd_eligibility."+k,"must be boolean")}
 if(x.finance_companies!==undefined){
  const plan=x.finance_companies;
  if(!obj(plan))bad("finance_companies","must be an object");
  Object.keys(plan).forEach(k=>{if(!["include","excluded"].includes(k))bad("finance_companies."+k,"unknown property")});
  if(plan.include!==undefined&&typeof plan.include!=="boolean")bad("finance_companies.include","must be boolean");
  if(plan.excluded!==undefined&&(!Array.isArray(plan.excluded)||plan.excluded.some(id=>typeof id!=="string"||!id.trim())||new Set(plan.excluded).size!==plan.excluded.length))bad("finance_companies.excluded","must be an array of different finance company IDs");
 }
 for(const k of ["compound","ait_enabled","actual_leap_year","show_timeline","show_ledger","show_plots"])if(x[k]!==undefined&&typeof x[k]!=="boolean")bad(k,"must be boolean");
 for(const k of ["options_file","plot_output_dir","report_output_file"])if(x[k]!==undefined&&(typeof x[k]!=="string"||!x[k].trim()))bad(k,"must be a non-empty string");
 const mode=x.simulation?.mode??"scoped";
 if(x.simulation!==undefined){
  if(!obj(x.simulation))bad("simulation","must be an object");
  Object.keys(x.simulation).forEach(k=>{if(!["mode","goal","continuous"].includes(k))bad("simulation."+k,"unknown property")});
  if(!["scoped","goal","continuous"].includes(mode))bad("simulation.mode","must be scoped, goal or continuous");
  for(const k of ["goal","continuous"])if(x.simulation[k]!==undefined&&mode!==k)bad("simulation."+k,"only available in "+k+" mode");
  if(mode==="goal"){
   const goal=x.simulation.goal;
   if(!obj(goal))bad("simulation.goal","required object in goal mode");
   Object.keys(goal).forEach(k=>{if(!["metric","target"].includes(k))bad("simulation.goal."+k,"unknown property")});
   if(goal.metric!==undefined&&goal.metric!=="account_balance")bad("simulation.goal.metric","must be account_balance");
   if(typeof goal.target!=="number"||!Number.isFinite(goal.target)||goal.target<=0)bad("simulation.goal.target","must be greater than zero");
  }
  if(mode==="continuous"&&x.simulation.continuous!==undefined){
   const plan=x.simulation.continuous;
   if(!obj(plan))bad("simulation.continuous","must be an object");
   Object.keys(plan).forEach(k=>{if(!["pattern","projection"].includes(k))bad("simulation.continuous."+k,"unknown property")});
   if(plan.pattern!==undefined&&!["auto","best_value","maturity_roll","payout_reinvest","build_up"].includes(plan.pattern))bad("simulation.continuous.pattern","must be auto, best_value, maturity_roll, payout_reinvest or build_up");
   if(plan.projection!==undefined&&!/^([1-9]|[12][0-9]|30)y$/.test(plan.projection))bad("simulation.continuous.projection","must be 1y to 30y");
  }
 }
 if(!obj(x.investment))bad("investment","required object");
 Object.keys(x.investment).forEach(k=>{if(!["start_date","end_date"].includes(k))bad("investment."+k,"unknown property")});
 if(x.investment.start_date===undefined)bad("investment.start_date","required");
 date(x.investment.start_date,"investment.start_date");
 if(mode!=="scoped"){if(x.investment.end_date!==undefined)bad("investment.end_date","only used in scoped date-range mode")}
 else if(x.investment.end_date===undefined)bad("investment.end_date","required for scoped date-range mode");else date(x.investment.end_date,"investment.end_date");
 if(!obj(x.accounts)||!Object.keys(x.accounts).length)bad("accounts","must be a non-empty object");
 for(const [id,a] of Object.entries(x.accounts)){const p="accounts."+id;if(!id.trim()||!obj(a))bad(p,"invalid account object");Object.keys(a).forEach(k=>{if(!["bank_id","label","balance","supports_efd","efd_only"].includes(k))bad(p+"."+k,"unknown property")});if(typeof a.bank_id!=="string"||!a.bank_id.trim())bad(p+".bank_id","required non-empty string");if(a.label!==undefined&&typeof a.label!=="string")bad(p+".label","must be a string");if(a.balance!==undefined&&(typeof a.balance!=="number"||!Number.isFinite(a.balance)||a.balance<0))bad(p+".balance","must be finite and non-negative");if(a.supports_efd!==undefined&&typeof a.supports_efd!=="boolean")bad(p+".supports_efd","must be boolean");if(a.efd_only!==undefined&&typeof a.efd_only!=="boolean")bad(p+".efd_only","must be boolean");if(a.efd_only===true&&a.supports_efd===false)bad(p+".efd_only","requires supports_efd to be true")}
 if(x.consolidation_account_id!==undefined&&typeof x.consolidation_account_id!=="string")bad("consolidation_account_id","must be an account ID");
 for(const kind of ["inflows","outflows"]){if(x[kind]!==undefined&&!Array.isArray(x[kind]))bad(kind,"must be an array");for(const [i,e] of (x[kind]||[]).entries()){const p=kind+"["+i+"]";if(!obj(e))bad(p,"must be an object");const t=e.type??"recurring";if(!["recurring","scheduled"].includes(t))bad(p+".type","must be recurring or scheduled");const allowed=["name","amount","account_id","type",...(t==="scheduled"?["dates"]:["interval","start_date","end_date"]),...(kind==="outflows"?["payment_policy"]:[])];Object.keys(e).forEach(k=>{if(!allowed.includes(k))bad(p+"."+k,"not valid for "+t+" "+kind)});if(typeof e.amount!=="number"||!Number.isFinite(e.amount)||e.amount<=0)bad(p+".amount","must be finite and greater than zero");if(typeof e.account_id!=="string"||!e.account_id.trim())bad(p+".account_id","required non-empty string");if(e.name!==undefined&&typeof e.name!=="string")bad(p+".name","must be a string");if(t==="scheduled"){if(!Array.isArray(e.dates)||!e.dates.length)bad(p+".dates","required non-empty array for scheduled events");e.dates.forEach((v,j)=>date(v,p+".dates["+j+"]"));if(new Set(e.dates.map(v=>String(v).trim().toLowerCase())).size!==e.dates.length)bad(p+".dates","must be unique")}else{try{if(typeof e.interval!=="string"||parsePeriod(e.interval).amount<1)throw Error()}catch{bad(p+".interval","required positive period such as 1m, 14d or 1y")}for(const k of ["start_date","end_date"])if(e[k]!==undefined)date(e[k],p+"."+k)}if(kind==="outflows"&&e.payment_policy!==undefined&&!["strict","defer","best_effort"].includes(e.payment_policy))bad(p+".payment_policy","must be strict, defer or best_effort")}}
 if(x.transfer_fees!==undefined){const f=x.transfer_fees;if(!obj(f))bad("transfer_fees","must be an object");Object.keys(f).forEach(k=>{if(!["default_inter_bank_fee","same_bank_fee","custom_fees"].includes(k))bad("transfer_fees."+k,"unknown property")});for(const k of ["default_inter_bank_fee","same_bank_fee"])if(f[k]!==undefined&&f[k]!==null&&(typeof f[k]!=="number"||!Number.isFinite(f[k])||f[k]<0))bad("transfer_fees."+k,"must be non-negative number or null");if(f.custom_fees!==undefined&&!Array.isArray(f.custom_fees))bad("transfer_fees.custom_fees","must be an array");for(const [i,c] of (f.custom_fees||[]).entries()){const p="transfer_fees.custom_fees["+i+"]";if(!obj(c)||Object.keys(c).some(k=>!["from_bank_id","to_bank_id","amount"].includes(k)))bad(p,"invalid custom fee object");for(const k of ["from_bank_id","to_bank_id"])if(typeof c[k]!=="string"||!c[k].trim())bad(p+"."+k,"required non-empty string");if(typeof c.amount!=="number"||!Number.isFinite(c.amount)||c.amount<0)bad(p+".amount","must be non-negative number")}}
 const gs=x.gaml_settings??x.gaml??x.strategy_settings?.gaml;if(x.gaml_settings!==undefined&&!obj(x.gaml_settings))bad("gaml_settings","must be an object");if(x.gaml!==undefined&&!obj(x.gaml))bad("gaml","must be an object");if(x.strategy_settings!==undefined&&(!obj(x.strategy_settings)||Object.keys(x.strategy_settings).some(k=>!["gaml","greedy","gss"].includes(k))||(x.strategy_settings.gaml!==undefined&&!obj(x.strategy_settings.gaml))||(x.strategy_settings.greedy!==undefined&&!obj(x.strategy_settings.greedy))||(x.strategy_settings.gss!==undefined&&!obj(x.strategy_settings.gss))))bad("strategy_settings","may contain only gaml, greedy and gss objects");if(gs){for(const [k,v] of Object.entries(gs)){if(!["beam_width","max_local_branches","max_decisions","state_cap","time_limit_ms"].includes(k))bad("gaml_settings."+k,"unknown setting");if(k==="time_limit_ms"){if(!Number.isInteger(v)||v<0)bad("gaml_settings."+k,"must be a non-negative integer")}else if(v!==null&&(!Number.isInteger(v)||v<1))bad("gaml_settings."+k,"must be positive integer or null")}if(gs.beam_width===null)bad("gaml_settings.beam_width","must be a positive integer")}const greedy=x.greedy_settings??x.greedy??x.strategy_settings?.greedy??{};if(!obj(greedy))bad("greedy_settings","must be an object");for(const [k,v] of Object.entries(greedy)){if(!["tenor_tiebreaker","plan_tenor_tiebreaker"].includes(k))bad("greedy_settings."+k,"unknown setting");if(!["shortest","longest"].includes(v))bad("greedy_settings."+k,"must be shortest or longest")}const gss=x.gss_settings??x.gss??x.strategy_settings?.gss??{};if(x.gss_settings!==undefined&&!obj(x.gss_settings))bad("gss_settings","must be an object");if(x.gss!==undefined&&!obj(x.gss))bad("gss","must be an object");for(const [k,v] of Object.entries(gss)){if(k!=="small_period_days")bad("gss_settings."+k,"unknown setting");if(!Number.isInteger(v)||v<1)bad("gss_settings."+k,"must be a positive integer")}
 return x;
}
