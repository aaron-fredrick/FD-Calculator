import {parseCSV} from "../io/csv.js";
import {escapeHtml as esc} from "./escape-html.js";
import {FDOption} from "../core/models.js";
import {getDatasetFreshness} from "../core/catalogue-freshness.js";
import {addPeriod,formatISODate} from "../core/dates.js";
import {validateConfiguration,resolveDate} from "../core/configuration.js?v=clearer-results-1";
import {validateConfigurationShape} from "../core/config-schema.js?v=clearer-results-1";
import {isFinanceCompany,scenarioBankIds} from "../core/finance-companies.js";
import {catalogueMinimum} from "../core/catalogue-minimum.js";
import {comparisonText,widerScenario} from "./bank-comparison.js";
import {clearDraftParts,loadDraftParts,saveDraftParts} from "./draft-storage.js";
import {SimulationWorkerRunner,simulationFingerprint,catalogueFingerprint,createWorkerPayload,rehydrateSimulationResult} from "./simulation-runner.js";
import {importCashPlan,importDate,intervalChoices} from "./scenario-import.js";
import {animateRemoval,animateNewRows,animateEntrance,transitionStrategySettings,scrollElementIntoView} from "./motion.js";
import {generateHtmlReport} from "../reporting/html.js";
import {goalConfidence,continuousNote,percentage,rangeConfidence} from "../reporting/planned-modes.js";
import {planView} from "./plan-view.js";
import {plainDate} from "../reporting/plan-summary.js";
import {configurationForReport} from "../core/simulation-modes.js";
const DATA_ROOT=new URL(import.meta.url).pathname.includes("/src/web/")?"../../data/":"../data/";
const $=id=>document.getElementById(id),S={banks:{},excludedCompanies:new Set(),index:{},keys:{},cache:new Map(),lastSimulationKey:null,accounts:[],inflows:[],outflows:[],customFees:[],url:null,raw:null,workerRunner:new SimulationWorkerRunner(),comparisonRunner:new SimulationWorkerRunner(),activeRunId:0,submissionSequence:0,isPreparing:false,formEditedWhileRunning:false,computeStartedAt:null,computeTimer:null};
const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()));let fieldErrorSequence=0;
function elapsedLabel(milliseconds){const total=Math.max(0,Math.floor(milliseconds/1000)),hours=Math.floor(total/3600),minutes=Math.floor((total%3600)/60),seconds=total%60;return hours?[hours,minutes,seconds].map(value=>String(value).padStart(2,"0")).join(":"):[minutes,seconds].map(value=>String(value).padStart(2,"0")).join(":")}
function updateElapsedTimer(){if(S.computeStartedAt===null)return;const timer=$("simulation-elapsed");timer.textContent="Elapsed "+elapsedLabel(performance.now()-S.computeStartedAt)}
function startElapsedTimer(restart=false){if(restart)stopElapsedTimer();if(S.computeTimer!==null)return;S.computeStartedAt=performance.now();$("simulation-elapsed").hidden=false;updateElapsedTimer();S.computeTimer=setInterval(updateElapsedTimer,250)}
function stopElapsedTimer(){const elapsed=S.computeStartedAt===null?0:performance.now()-S.computeStartedAt;if(S.computeTimer!==null)clearInterval(S.computeTimer);S.computeTimer=null;S.computeStartedAt=null;const timer=$("simulation-elapsed");if(timer){timer.hidden=true;timer.textContent=""}return elapsed}
function markFormEdited(){if(!S.isPreparing&&!S.workerRunner.active)return;S.formEditedWhileRunning=true;$("simulation-edit-note").hidden=false}
const PATTERN_NOTES={
 auto:"Tries every pattern, with money kept in each account or gathered in one, and keeps the most profitable.",
 maturity_roll:"Opens the deposit with the best yearly yield and repeats it each time it matures.",
 payout_reinvest:"Also considers deposits that pay monthly or yearly, and reinvests each payout.",
 build_up:"Uses short deposits while money builds up to the minimum of a better one."
};
const GOAL_NOTES={
 gaml:"Finds the earliest date using repeating patterns, GSS and Greedy, then looks for an even earlier one with Absolute R+.",
 greedy:"Finds the earliest date using Greedy only. Fast, but another strategy may get there sooner.",
 gss:"Finds the earliest date using GSS only. Fast, but another strategy may get there sooner."
};
function syncStrategySettings(strategy=$("strategy-choice").value){
 const mode=$("simulation-mode").value;
 const greedy=strategy==="greedy";
 const gaml=strategy==="gaml";
 transitionStrategySettings(gaml?"gaml-settings-panel":greedy?"greedy-settings":"gss-settings");
 $("strategy-description").textContent=mode==="continuous"?PATTERN_NOTES[$("continuous-pattern").value]:mode==="goal"?GOAL_NOTES[strategy]:gaml
  ?"Compares several planning methods and shows how close the plan is to the best possible. Best choice for most plans."
  :greedy
   ?"A fast heuristic that selects plans from the current state; it does not guarantee the best full-horizon result."
   :"Evaluates scoped split and consolidation plans while preserving liquidity for scheduled obligations. It does not prove global optimality.";
}
const today=()=>{let d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
const simulationMode=()=>$("simulation-mode").value;
/** Last date a cash-flow plan may use. Goals can take up to 30 years. */
function effectiveEndDate(){
 const start=$("start-date").value,period={goal:"30y",continuous:$("projection-period").value}[simulationMode()];
 if(!period)return $("end-date").value;
 return start?formatISODate(addPeriod(start,period)):"";
}
/** Recurring plans that ran to the old end date keep running to the new one. */
function followPlanEnd(){
 syncAccounts();syncSchedules();
 for(const plan of [...S.inflows,...S.outflows])if(!plan.end_date||plan.end_date===S.planEnd)plan.end_date=effectiveEndDate();
 renderSimulationMode();renderSchedules();syncStrategySettings();
}
function renderSimulationMode(){
 const mode=simulationMode(),goal=mode==="goal",continuous=mode==="continuous";
 $("scoped-end-field").hidden=mode!=="scoped";$("end-date").required=mode==="scoped";
 $("goal-target-field").hidden=!goal;$("goal-target").required=goal;$("goal-target").disabled=!goal;
 $("projection-field").hidden=!continuous;$("continuous-pattern-field").hidden=!continuous;$("strategy-choice-field").hidden=continuous;$("strategy-settings").hidden=continuous;
 $("period-hint").textContent=goal
  ?"Finds the earliest date your goal account can hold this amount. Withdrawals planned after that date are not counted."
  :continuous?"Finds the deposit pattern that grows your money fastest if you keep repeating it."
  :"Deposits that mature after the end date are not used.";
 $("consolidation-hint").textContent=goal
  ?"Choose the account that should hold your goal amount. Money in your other accounts can help and is moved there by the goal date."
  :"Choose where remaining cash is attributed at the end. This does not move money between accounts.";
 document.querySelectorAll("[data-primary-label]").forEach(label=>{label.textContent=primaryLabel()});
 S.planEnd=effectiveEndDate();
}
const primaryLabel=()=>simulationMode()==="goal"?"Goal account":"Consolidation account";
const id=()=>Math.random().toString(36).slice(2,9),err=m=>{$("error").textContent=m;$("error").hidden=!m};
function setCatalogStatus(message,state){for(const status of [$("catalog-status"),$("catalog-status-mobile")]){status.textContent=message;status.classList.remove("is-loading","is-ready","is-error");if(state)status.classList.add("is-"+state)}}
function setCatalogueReady(ready){const form=$("scenario-form");form.setAttribute("aria-busy",String(!ready));form.querySelectorAll("input,select,button").forEach(control=>{control.disabled=!ready});$("import-config").disabled=!ready;$("export-config").disabled=!ready}
function clearFieldErrors(){
 const notes=[...document.querySelectorAll(".field-error")];
 const noteIds=new Set(notes.map(note=>note.id).filter(Boolean));
 document.querySelectorAll("[aria-describedby]").forEach(el=>{
  const remaining=(el.getAttribute("aria-describedby")||"").split(/\s+/).filter(id=>id&&!noteIds.has(id));
  if(remaining.length)el.setAttribute("aria-describedby",remaining.join(" "));
  else el.removeAttribute("aria-describedby");
 });
 notes.forEach(note=>note.remove());
 document.querySelectorAll(".invalid-field").forEach(n=>n.classList.remove("invalid-field"));
 document.querySelectorAll("[aria-invalid=true]").forEach(n=>n.removeAttribute("aria-invalid"));
}
function markField(el,message){
 if(!el)return;
 const label=el.closest(".choice")||el.closest("label")||el.parentElement;
 if(!label)return;
 label.classList.add("invalid-field");
 el.setAttribute("aria-invalid","true");
 const note=document.createElement("small");
 note.className="field-error";
 note.id="field-error-"+(++fieldErrorSequence);
 note.textContent=message;
 const describedBy=(el.getAttribute("aria-describedby")||"").split(/\s+/).filter(Boolean);
 if(!describedBy.includes(note.id))describedBy.push(note.id);
 el.setAttribute("aria-describedby",describedBy.join(" "));
 label.append(note);
 el.focus({preventScroll:true});
 scrollElementIntoView(el,{block:"center"});
}
function safeSimulationError(error){
 const message=String(error?.message||error||"").replace(/^Account (\S+) has no/,(text,accountId)=>{const account=S.accounts.find(item=>item.id===accountId);return account?.label?"Account “"+account.label+"” has no":text});
 if(/^(Complete the dates|Add at least one account|No investable capital|Every account needs|The strategy could not satisfy|Invalid |Unknown |Outflow |Inflow |Account |Investment |Goal |No valid plan|No repeating pattern|No FD can be opened|No compatible FD products|No FD option|No FD product rows|Unable to load)/i.test(message))return message;
 if(/Web Workers are not supported/i.test(message))return "This browser does not support the background calculations required by FD Cal. Use a modern browser with Web Worker support.";
 console.error("FD Cal calculation failed:",error);
 return "The calculation could not be completed. Check the scenario inputs and try again. If the problem persists, use Get support.";
}
function showError(message,displayMessage=message){clearFieldErrors();err(displayMessage);let target=null,detail=String(message||"");
 const accountMatch=detail.match(/accounts\[([^\]]+)\]\.([a-z_]+)/i);
 if(accountMatch){const row=[...document.querySelectorAll(".account")].find(n=>n.dataset.id===accountMatch[1]);const field=accountMatch[2];target=row?.querySelector(field==="balance"?"[data-balance]":field==="label"?"[data-label]":field==="supports_efd"||field==="efd_only"?"[data-products]":"[data-bank]")}
 if(!target&&/consolidation_account_id/i.test(detail))target=document.querySelector('input[name="primary"]');
 if(!target&&/investment (start|end) date/i.test(detail))target=$(detail.match(/investment (start|end) date/i)[1].toLowerCase()+"-date");
 if(!target){for(const kind of ["inflow","outflow"]){const item=S[kind+"s"].find(x=>detail.startsWith(kind+" "+x.name+" "));if(item){const row=document.querySelector('.schedule[data-id="'+item.id+'"]');target=row?.querySelector(detail.includes("amount")?"[data-amount]":detail.includes("account")?"[data-account]":detail.includes("interval")?"[data-interval]":detail.includes("payment_policy")?"[data-policy]":item.type==="scheduled"?"[data-date-entry]":"[data-end]");break}}}
 if(!target&&/unknown bank_id|no compatible FD products|no FD option index|no FD product rows/i.test(detail)){const idMatch=detail.match(/Account ([^ ]+)/i);const row=idMatch&&[...document.querySelectorAll(".account")].find(n=>n.dataset.id===idMatch[1]);target=row?.querySelector(/set to eFDs only/.test(detail)?"[data-products]":"[data-bank]")}
 if(!target&&/^goal (amount|target)/i.test(detail))target=$("goal-target");
 if(!target&&/investment|date/i.test(detail))target=$("end-date");
 if(target)markField(target,detail);else scrollElementIntoView($("error"),{block:"center"})
}
async function csv(path){let r=await fetch(path);if(!r.ok)throw Error("Unable to load "+path+" ("+r.status+")");return parseCSV(await r.text(),path)}
async function init(){setCatalogueReady(false);setCatalogStatus("Loading bank catalogue…","loading");try{
 $("start-date").value=today();let end=new Date();end.setFullYear(end.getFullYear()+1);$("end-date").value=[end.getFullYear(),String(end.getMonth()+1).padStart(2,"0"),String(end.getDate()).padStart(2,"0")].join("-");renderSimulationMode();
 const [banks,index]=await Promise.all([csv(DATA_ROOT+"banks/banks.csv"),csv(DATA_ROOT+"fd_options/fd_options.csv")]);
 banks.forEach(b=>S.banks[b.id]=b);index.forEach(x=>{S.index[x.bank_id]=x;S.keys[x.bank_id]=x.bank_key});
 const companyCount=banks.filter(isFinanceCompany).length;
 setCatalogStatus((banks.length-companyCount)+" banks and "+companyCount+" finance companies loaded","ready");
 setCatalogueReady(true);renderCompanies();wire();if(!restoreDraft())addAccount();
 }catch(e){setCatalogueReady(false);setCatalogStatus("Catalogue unavailable","error");err("The bank catalogue could not be loaded. Check your connection and reload the page. "+(e.message||String(e)))}}
function bankDisclosure(bankId){
 const entry=S.index[bankId]||{};
 const labels={populated_direct:"Direct bank source",populated_secondary:"Secondary source",no_public_rate_verified:"No public rate verified"};
 const status=labels[entry.research_status]||entry.research_status||"Source status not recorded";
 return esc(status)+" · "+esc(getDatasetFreshness(entry.dataset_reviewed_at).label);
}
function bankOptions(selected){return Object.entries(S.banks).filter(([k,b])=>k===selected||!isFinanceCompany(b)).sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([k,b])=>{let ok=S.index[k]?.research_status!=="no_public_rate_verified";return '<option value="'+esc(k)+'" '+(k===selected?"selected":"")+' '+(!ok?"disabled":"")+'>'+esc(b.name)+(ok?"":" — no rate data")+'</option>'}).join("")}
const hasRates=id=>S.index[id]&&S.index[id].research_status!=="no_public_rate_verified";
const companies=()=>Object.values(S.banks).filter(isFinanceCompany).sort((a,b)=>a.name.localeCompare(b.name));
/** Set ticks as properties, not attributes, so session replay cannot record the choice. */
function renderCompanies(){
 $("finance-company-list").innerHTML=companies().map(company=>'<label><input type="checkbox" data-company value="'+esc(company.id)+'"><span>'+esc(company.name)+(hasRates(company.id)?"":"<small>No rate data</small>")+'</span></label>').join("");
 $("finance-company-list").querySelectorAll("[data-company]").forEach(box=>{box.disabled=!hasRates(box.value)});
 syncCompanies();
}
function syncCompanies(){
 const boxes=[...$("finance-company-list").querySelectorAll("[data-company]")].filter(box=>!box.disabled);
 boxes.forEach(box=>{box.checked=!S.excludedCompanies.has(box.value)});
 $("finance-company-choice").hidden=!$("include-finance-companies").checked;
 $("finance-company-count").textContent=boxes.filter(box=>box.checked).length+" of "+boxes.length+" selected";
}
function chooseCompanies(boxes,selected){for(const box of boxes)selected?S.excludedCompanies.delete(box.value):S.excludedCompanies.add(box.value);syncCompanies()}
function accountOptions(selected){return S.accounts.map(a=>'<option value="'+esc(a.id)+'" '+(a.id===selected?"selected":"")+'>'+esc(a.label||a.id)+'</option>').join("")}
const PRODUCT_CHOICES=[["standard","Standard only"],["all","Both"],["efd","eFDs only"]];
function productChoice(selected,position){return '<fieldset class="choice"><legend>Which FDs can this account open?</legend><div class="segments">'+PRODUCT_CHOICES.map(([value,label])=>'<label><input type="radio" name="products-'+position+'" data-products value="'+value+'" '+(value===selected?"checked":"")+'><span>'+label+'</span></label>').join("")+'</div></fieldset>'}
function renderAccounts(){const existingIds=new Set([...$("accounts-list").querySelectorAll(".account")].map(card=>card.dataset.id)); $("accounts-list").innerHTML=S.accounts.map((a,i)=>'<article class="account '+(a.primary?"is-consolidation":"")+'" data-id="'+esc(a.id)+'"><div class="item-head"><b>Account '+(i+1)+'</b><label class="primary-radio"><input type="radio" name="primary" value="'+esc(a.id)+'" '+(a.primary?"checked":"")+'> <span data-primary-label>'+primaryLabel()+'</span></label><button class="remove-icon" data-remove-account="'+esc(a.id)+'" type="button" aria-label="Remove account" title="Remove account"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="trash-lid" d="M4 6.5h16M9 6.5V4h6v2.5"/><path d="M6.5 7.5 7.5 20h9l1-12.5M10 10.5v6M14 10.5v6"/></svg></button></div><div class="account-fields"><label>Bank<select data-bank>'+bankOptions(a.bank_id)+'</select></label><label>Account label<input data-label value="'+esc(a.label)+'" placeholder="Main savings"></label><label>Starting balance (LKR)<input data-balance type="number" min="0" step=".01" value="'+a.balance+'"></label>'+productChoice(a.products,i)+'</div><small class="bank-source-disclosure" data-bank-source>'+bankDisclosure(a.bank_id)+'</small></article>').join("");animateNewRows($("accounts-list"),".account",existingIds);}
function syncAccounts(){document.querySelectorAll(".account").forEach(c=>{let a=S.accounts.find(x=>x.id===c.dataset.id);if(a){a.bank_id=c.querySelector("[data-bank]").value;a.label=c.querySelector("[data-label]").value.trim();a.balance=c.querySelector("[data-balance]").value;a.products=c.querySelector("[data-products]:checked").value}})}
function addAccount(bank=Object.keys(S.banks).find(k=>S.index[k]?.research_status!=="no_public_rate_verified")){if(!bank)return;S.accounts.push({id:"account_"+id(),bank_id:bank,label:S.banks[bank].name+" account",balance:0,products:"standard",primary:!S.accounts.length});renderAccounts();renderSchedules()}
function scheduleDates(value){return (Array.isArray(value)?value:String(value??"").split(",")).map(v=>String(v).trim()).filter(Boolean)}
function renderOne(kind){const container=$(kind+"s-list"),existingIds=new Set([...container.querySelectorAll(".schedule")].map(card=>card.dataset.id));let list=S[kind+"s"];container.innerHTML=list.map((x,i)=>'<article class="schedule" data-kind="'+kind+'" data-id="'+x.id+'"><div class="item-head"><b>'+(kind==="inflow"?"Inflow ":"Outflow ")+(i+1)+'</b><button class="remove-icon" data-remove="'+x.id+'" type="button" aria-label="Remove '+(kind==="inflow"?"inflow":"outflow")+'" title="Remove '+(kind==="inflow"?"inflow":"outflow")+'" ><svg viewBox="0 0 24 24" aria-hidden="true"><path class="trash-lid" d="M4 6.5h16M9 6.5V4h6v2.5"/><path d="M6.5 7.5 7.5 20h9l1-12.5M10 10.5v6M14 10.5v6"/></svg></button></div><div class="schedule-fields"><label>Name<input data-name value="'+esc(x.name)+'"></label><label>Amount (LKR)<input data-amount type="number" min=".01" step=".01" value="'+esc(x.amount)+'"></label><label>Account<select data-account>'+accountOptions(x.account_id)+'</select></label><label>Schedule<select data-type><option value="recurring" '+(x.type==="recurring"?"selected":"")+'>Recurring</option><option value="scheduled" '+(x.type==="scheduled"?"selected":"")+'>Specific dates</option></select></label><label data-recurring '+(x.type!=="recurring"?"hidden":"")+'><span>Interval</span><select data-interval>'+intervalChoices(x.interval).map(([v,label])=>'<option value="'+esc(v)+'" '+(x.interval===v?"selected":"")+'>'+label+'</option>').join("")+'</select></label><label data-recurring '+(x.type!=="recurring"?"hidden":"")+'><span>First date</span><input data-start type="date" value="'+esc(x.start_date)+'"></label><label data-recurring '+(x.type!=="recurring"?"hidden":"")+'><span>Last date</span><input data-end type="date" value="'+esc(x.end_date)+'"></label><label class="wide" data-scheduled '+(x.type!=="scheduled"?"hidden":"")+'><span>Specific dates</span><div class="date-entry-row"><input data-date-entry type="date" aria-label="Choose a cash-flow date"><button class="secondary small" type="button" data-add-date>Add date</button></div><input data-dates type="hidden" value="'+esc(x.dates||"")+'"><div class="date-chip-list" data-date-chips>'+(scheduleDates(x.dates).map(date=>'<span class="date-chip '+(date<$("start-date").value||date>effectiveEndDate()?"is-outside":"")+'">'+esc(date)+'<button type="button" data-remove-date="'+esc(date)+'" aria-label="Remove date '+esc(date)+'">×</button></span>').join("")||'<span class="muted date-empty">No dates added</span>')+'</div><small>Add one or more dates with the date picker. Dates must be within the simulation period.</small></label>'+(kind==="outflow"?'<label><span class="field-label">Payment policy<button class="help-tip" type="button" aria-label="Help: Strict: fail if the account cannot pay the full amount. Defer: carry the full unpaid amount forward. Best effort: pay what is available and carry any remainder forward." aria-expanded="false" data-tooltip="Strict: fail if the account cannot pay the full amount. Defer: carry the full unpaid amount forward. Best effort: pay what is available and carry any remainder forward.">?</button></span><select data-policy>'+["strict","defer","best_effort"].map(v=>'<option value="'+v+'" '+(x.policy===v?"selected":"")+'>'+({strict:"Strict",defer:"Defer",best_effort:"Best effort"}[v])+'</option>').join("")+'</select></label>':"")+'</div></article>').join("");animateNewRows(container,".schedule",existingIds)}
function renderSchedules(){renderOne("inflow");renderOne("outflow")}
// Do not set min/max on the date pickers: Clarity masks values and text, but records those attributes as they are.
// The period is enforced when a date is added.
function updateDateChipBounds(){const start=$("start-date").value,end=effectiveEndDate();document.querySelectorAll(".schedule[data-kind]").forEach(card=>{card.querySelectorAll("[data-date-chips] .date-chip").forEach(chip=>{const date=chip.firstChild?.textContent?.trim();chip.classList.toggle("is-outside",!!date&&(date<start||date>end))})})}
function syncSchedules(){for(let kind of ["inflow","outflow"])document.querySelectorAll('.schedule[data-kind="'+kind+'"]').forEach(c=>{let x=S[kind+"s"].find(v=>v.id===c.dataset.id);if(!x)return;let v=s=>c.querySelector(s)?.value;Object.assign(x,{name:v("[data-name]"),amount:v("[data-amount]"),account_id:v("[data-account]"),type:v("[data-type]"),interval:v("[data-interval]"),start_date:v("[data-start]"),end_date:v("[data-end]"),dates:v("[data-dates]"),policy:v("[data-policy]")||"strict"})})}
function addPlan(kind){if(!S.accounts.length){err("Add a bank account before creating cash-flow plans.");return}S[kind+"s"].push({id:id(),name:"",amount:"",account_id:S.accounts[0].id,type:"recurring",interval:"1m",start_date:$("start-date").value,end_date:effectiveEndDate(),dates:"",policy:"strict"});renderSchedules()}
function raw(){syncAccounts();syncSchedules();let accounts={};S.accounts.forEach(a=>accounts[a.id]={bank_id:a.bank_id,label:a.label,balance:Number(a.balance),supports_efd:a.products!=="standard",efd_only:a.products==="efd"});
 const start=$("start-date").value,end=effectiveEndDate();
 const mode=simulationMode();
 const simulation=mode==="goal"?{mode,goal:{metric:"account_balance",target:Number($("goal-target").value)}}
  :mode==="continuous"?{mode,continuous:{pattern:$("continuous-pattern").value,projection:$("projection-period").value}}:{mode};
 const investment={start_date:start,...(mode==="scoped"?{end_date:end}:{})};
 let schedule=(arr,kind)=>arr.map(x=>({name:x.name,amount:Number(x.amount),account_id:x.account_id,type:x.type,...(x.type==="recurring"?{interval:x.interval,start_date:x.start_date||start,...(x.end_date||end?{end_date:x.end_date||end}:{})}:{dates:String(x.dates).split(",").map(s=>s.trim()).filter(Boolean)}),...(kind==="outflow"?{payment_policy:x.policy}:{})}));
 return {fd_eligibility:{include_senior:$("include-senior-fds").checked,include_minor:$("include-minor-fds").checked},finance_companies:{include:$("include-finance-companies").checked,excluded:[...S.excludedCompanies].sort()},strategy:$("strategy-choice").value,simulation,investment,accounts,consolidation_account_id:(S.accounts.find(a=>a.primary)||S.accounts[0])?.id,inflows:schedule(S.inflows,"inflow"),outflows:schedule(S.outflows,"outflow"),transfer_fees:{default_inter_bank_fee:$("inter-fee").value.trim()===""?null:Number($("inter-fee").value),same_bank_fee:$("same-fee").value.trim()===""?null:Number($("same-fee").value),custom_fees:S.customFees},compound:$("compound").checked,ait_enabled:$("ait").checked,actual_leap_year:$("leap-year").checked,gaml_settings:{beam_width:Number($("beam-width").value),max_local_branches:$("local-branches").value===""?null:Number($("local-branches").value),max_decisions:$("unlimited-decision-cap").checked?null:Number($("decision-cap").value),time_limit_ms:Number($("time-limit-seconds").value)*1000},greedy_settings:{tenor_tiebreaker:$("tenor-tiebreaker").value,plan_tenor_tiebreaker:$("plan-tenor-tiebreaker").value},gss_settings:{small_period_days:Number($("small-period-days").value||30)}}
}
async function getOptions(ids) {
 const lists=await Promise.all([...new Set(ids)].map(async bank=>{
  if (!S.cache.has(bank)) {
   const row=S.index[bank];
   if (!row) throw Error("No FD option index entry for "+bank);
   const rows=await csv(DATA_ROOT+"fd_options/"+row.options_file);
   const key=String(row.bank_key).toLowerCase();
   const opts=[],rejected=[];
   for(let i=0;i<rows.length;i++) {
    const r=rows[i],label=String(r.name??"").trim();
    try {
     opts.push(new FDOption({
      label,period_str:r.period,annual_rate:Number(r.annual_rate),
      ...catalogueMinimum(r.min_amount),
      payout_type:r.payout_type||"cumulative",payout_period_str:r.payout_period||"",
      bank_key:key,bank_id:bank,is_efd:String(r.eFD).toLowerCase()==="true",
      customer_segment:r.customer_segment||"general",
      min_age:r.min_age===""?null:r.min_age,max_age:r.max_age===""?null:r.max_age,
      min_age_inclusive:r.min_age_inclusive===""||r.min_age_inclusive==null?true:String(r.min_age_inclusive).toLowerCase()==="true",
      max_age_inclusive:r.max_age_inclusive===""||r.max_age_inclusive==null?true:String(r.max_age_inclusive).toLowerCase()==="true",
      guardian_required:r.guardian_required===""||r.guardian_required==null?null:String(r.guardian_required).toLowerCase()==="true",
      source_url:r.source_url||"",source_effective_date:r.source_effective_date||"",
      source_type:r.source_type||"",source_notes:r.notes||""
     }));
    } catch(error) {
     rejected.push("row "+(i+2)+" ("+(label||"unnamed")+"): "+error.message);
    }
   }
   if(rejected.length)console.warn("[FD Cal] Rejected invalid FD catalogue rows for "+bank+":\n"+rejected.join("\n"));
   if(!opts.length)throw Error((S.banks[bank]?.name||bank)+" has no valid FD products in the current dataset. "+rejected.join("; "));
   S.cache.set(bank,opts);
  }
  return S.cache.get(bank);
 }));
 return lists.flat();
}
function applyConfig(x){if(!x||typeof x!=="object"||!x.investment||!x.accounts)throw Error("Invalid scenario configuration.");x.gaml_settings=x.gaml_settings??x.gaml??x.strategy_settings?.gaml??{};x.greedy_settings=x.greedy_settings??x.greedy??x.strategy_settings?.greedy??{};x.gss_settings=x.gss_settings??x.gss??x.strategy_settings?.gss??{};
 const startDate=importDate(x.investment.start_date,"",{today:today()}),legacyTimeBased=x.simulation?.mode==="time_based",mode=["goal","continuous"].includes(x.simulation?.mode)?x.simulation.mode:"scoped",projection=x.simulation?.continuous?.projection??"10y",endDate=mode!=="scoped"?(startDate?formatISODate(addPeriod(startDate,mode==="goal"?"30y":projection)):""):legacyTimeBased?formatISODate(addPeriod(startDate,x.simulation.duration)):importDate(x.investment.end_date,"",{startDate,today:today()}),period={startDate,endDate,today:today()};
 $("start-date").value=startDate;$("end-date").value=mode==="scoped"?endDate||today():formatISODate(addPeriod(startDate||today(),"1y"));$("simulation-mode").value=mode;
 if(mode==="goal")$("goal-target").value=x.simulation.goal?.target||"";
 if(mode==="continuous"){
  const period=$("projection-period");
  if(![...period.options].some(option=>option.value===projection))period.add(new Option(parseInt(projection,10)+" years",projection));
  period.value=projection;$("continuous-pattern").value=x.simulation.continuous?.pattern??"auto";
 }
 renderSimulationMode();
 S.accounts=Object.entries(x.accounts||{}).map(([k,a])=>({id:k,bank_id:a.bank_id,label:a.label||k,balance:a.balance??0,products:a.efd_only===true?"efd":(a.supports_efd??true)?"all":"standard",primary:k===x.consolidation_account_id}));
 S.inflows=(x.inflows||[]).map(a=>({id:id(),...importCashPlan(a,period)}));
 S.outflows=(x.outflows||[]).map(a=>({id:id(),...importCashPlan(a,period),policy:a.payment_policy||"strict"}));
 $("include-senior-fds").checked=x.fd_eligibility?.include_senior===true;$("include-minor-fds").checked=x.fd_eligibility?.include_minor===true;$("include-finance-companies").checked=x.finance_companies?.include===true;S.excludedCompanies=new Set((x.finance_companies?.excluded??[]).filter(id=>isFinanceCompany(S.banks[id])&&hasRates(id)));syncCompanies();$("strategy-choice").value=["greedy","gaml","gss"].includes(x.strategy)?x.strategy:"gaml";syncStrategySettings();$("inter-fee").value=x.transfer_fees?.default_inter_bank_fee??30;$("same-fee").value=x.transfer_fees?.same_bank_fee??0;S.customFees=x.transfer_fees?.custom_fees??[];renderCustomFees();$("compound").checked=!!x.compound;$("ait").checked=x.ait_enabled??true;$("leap-year").checked=x.actual_leap_year??true;$("beam-width").value=x.gaml_settings?.beam_width??256;$("local-branches").value=x.gaml_settings.max_local_branches===null?"":x.gaml_settings.max_local_branches??128;const hasCap=Object.prototype.hasOwnProperty.call(x.gaml_settings,"max_decisions")||Object.prototype.hasOwnProperty.call(x.gaml_settings,"state_cap");const configuredCap=Object.prototype.hasOwnProperty.call(x.gaml_settings,"max_decisions")?x.gaml_settings.max_decisions:x.gaml_settings.state_cap??10000;$("unlimited-decision-cap").checked=hasCap&&configuredCap===null;$("decision-cap").disabled=hasCap&&configuredCap===null;$("decision-cap").value=configuredCap===null?10000:configuredCap;$("time-limit-seconds").value=(x.gaml_settings?.time_limit_ms??30000)/1000;$("tenor-tiebreaker").value=x.greedy_settings?.tenor_tiebreaker??"shortest";$("plan-tenor-tiebreaker").value=x.greedy_settings?.plan_tenor_tiebreaker??"shortest";$("small-period-days").value=x.gss_settings?.small_period_days??30;renderAccounts();renderSchedules();clearFieldErrors();err("")}
function renderCustomFees(){const bank=id=>S.banks[id]?.name||id;$("custom-fees").hidden=!S.customFees.length;$("custom-fees-list").textContent=S.customFees.map(fee=>bank(fee.from_bank_id)+" → "+bank(fee.to_bank_id)+": LKR "+Number(fee.amount).toFixed(2)).join("; ")}
function saveDraft(){try{const draft=raw();saveDraftParts(localStorage,draft);S.raw=draft}catch(e){console.warn("FD Cal draft could not be saved:",e)}}
function restoreDraft(){try{const saved=loadDraftParts(localStorage);if(!saved)return false;applyConfig({...raw(),...saved});return S.accounts.length>0}catch(e){console.warn("FD Cal saved draft could not be restored:",e);try{clearDraftParts(localStorage)}catch{}return false}}
function clearSavedDraft(event){
 event.stopPropagation();
 if(!window.confirm("Clear the saved FD Cal draft from this browser? Current inputs will remain in this tab."))return;
 try{
  clearDraftParts(localStorage);
  S.raw=null;
  $("draft-storage-status").textContent="Saved draft cleared from this browser. Current inputs remain in this tab; editing them will save a new draft.";
 }catch(error){
  console.warn("FD Cal saved draft could not be cleared:",error);
  $("draft-storage-status").textContent="The saved draft could not be cleared. Check this browser’s site-storage permissions.";
 }
}
function download(blob,name){let u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500)}
function exportRaw(){download(new Blob([JSON.stringify(raw(),null,2)],{type:"application/json"}),"fd-cal-config.json")}
/** Shown after the plan, so nobody waits for it. A newer run cancels it. */
async function compareOtherBanks(raw,options,own,requestId){
 const current=()=>requestId===S.activeRunId?$("bank-comparison"):null;
 current().textContent="Checking what other banks would pay…";
 let text={finding:"",next:""};
 try{
  const wider=await widerScenario(raw,{bankRegistry:S.banks,bankKeyById:S.keys,datasetIndex:S.index,options,loadOptions:getOptions,today:today()});
  if(!current())return;
  if(wider){
   wider.config.bank_registry=S.banks;
   const run=S.comparisonRunner.run(createWorkerPayload(wider.config),simulationFingerprint(wider.config));
   text=comparisonText(own,rehydrateSimulationResult(await run.promise,FDOption),wider,raw);
  }
 }catch(error){
  if(error?.name==="AbortError")return;
  console.warn("[FD Cal] Other banks could not be compared:",error);
  text={finding:"",next:"Other banks could not be compared this time."};
 }
 if(!current())return;
 const finding=document.createElement("b");finding.textContent=text.finding;
 current().replaceChildren(finding," "+text.next);
}
function results(r,c,html){
 if(S.url)URL.revokeObjectURL(S.url);
 S.url=URL.createObjectURL(new Blob([html],{type:"text/html"}));
 const goal=r.goal_outcome??null;
 const start=c.start.toISOString().slice(0,10),end=r.end_date.toISOString().slice(0,10);
 $("plan-summary").innerHTML=planView(r,c);
 $("result-period").textContent=goal
  ? start+" — "+end+" · goal · "+r.strategy_name+" · "+(goal.achieved?(goal.stopping_reason==="goal_achieved_on_final_consolidation"?"reached only on final sweep ":"achieved ")+goal.achievement_date+" ("+goal.elapsed_days+" days)":"not reached · "+goal.stopping_reason)
  : "Planned with "+r.strategy_name+(r.range_outcome&&r.range_outcome.planned_by!==r.strategy_name?" ("+r.range_outcome.planned_by+")":"")+"."+(r.range_outcome?" "+rangeConfidence(r.range_outcome):"");
 const balanceGoal=goal?.metric==="account_balance",continuous=r.continuous_outcome??null;
 if(balanceGoal)$("result-period").textContent=goalConfidence(goal);
 if(continuous)$("result-period").textContent="Repeat: "+continuous.steps.map(step=>step.option+" at "+(c.accounts.find(a=>a.id===step.account_id)?.label||step.account_id)).join("; ")+". "+continuousNote(continuous);
 const moneyValue=value=>"LKR "+Number(value??0).toLocaleString("en-LK",{minimumFractionDigits:2,maximumFractionDigits:2});
 const vals=balanceGoal?[
  ["Goal amount",goal.target,"money"],["Goal date",goal.achievement_date,"date"],["Time to goal",goal.elapsed_days,"days"],
  ["Balance on goal date",goal.actual,"money"],["Fastest plan",goal.planned_by,"text"],
  ["Net interest",r.net_interest_after_ait,"money"],["Transfer fees",r.total_transfer_fees,"money"],["Capital invested",r.contributed_capital,"money"]
 ]:continuous?[
  ["Best pattern",continuous.pattern_name,"text"],["Yearly return",percentage(continuous.annual_return),"text"],
  ["Money kept at",continuous.home_account_id?c.accounts.find(a=>a.id===continuous.home_account_id)?.label:"Each own account","text"],
  ...continuous.checkpoints.map(point=>[point.years?"After "+point.years+(point.years===1?" year":" years"):"On "+point.date,point.value,"money"])
 ]:goal?[
  ["Goal target",goal.target,"money"],
  ["Credited net interest",goal.actual,"money"],
  ["Time to goal",goal.elapsed_days,"days"],
  ["Achievement date",goal.achievement_date,"date"],
  [goal.achieved?"Overshoot":"Remaining shortfall",goal.achieved?goal.overshoot:goal.shortfall,"money"],
  ["Portfolio net interest (all accounts)",r.net_interest_after_ait,"money"],
  ["Transfer fees",r.total_transfer_fees,"money"],
  ["Capital invested",r.total_principal,"money"]
 ]:[
  ["Gross interest",r.total_interest,"money"],["AIT withheld",r.ait_withheld,"money"],
  ["Transfer fees",r.total_transfer_fees,"money"],["Net interest",r.net_interest_after_ait,"money"],
  ["Pre-withdrawal value",r.pre_withdrawal_value,"money"],["Outflows paid",r.total_outflows_paid,"money"],["Outstanding liabilities",r.outstanding_liabilities,"money"],["Closing net worth",r.closing_net_worth,"money"],["Capital invested",r.contributed_capital,"money"]
 ];
 $("metrics").innerHTML=vals.map((x,i)=>{
  const value=x[2]==="money"?moneyValue(x[1]):x[2]==="days"?(x[1]===null||x[1]===undefined?"—":Number(x[1]).toLocaleString("en-LK")+" days"):x[2]==="date"&&x[1]?plainDate(x[1]):esc(x[1]??"Not achieved");
  return '<div class="metric '+(goal||continuous?i<2?"is-key":"":i===3||i===4?"is-key":"")+'"><small>'+x[0]+'</small><strong>'+value+'</strong></div>';
 }).join("");
 $("download-report").onclick=()=>download(new Blob([html],{type:"text/html"}),"fd-cal-report.html");
 $("open-report").onclick=()=>window.open(S.url,"_blank","noopener");
 $("download-result-config").onclick=exportRaw;
 $("results").hidden=false;animateEntrance($("results"));
 scrollElementIntoView($("results"));
}
const PRIVACY_STORAGE_KEY="fd-cal:privacy-preferences:v1";
const GTM_CONTAINER_ID="GTM-TNC567R4";
const CLARITY_PROJECT_ID="zb1y50hjaw";
let analyticsEnabled=false,googleTagManagerLoaded=false,clarityLoaded=false,googleTagQueueInitialised=false;
function readPrivacyPreferences(){
 try{const value=JSON.parse(localStorage.getItem(PRIVACY_STORAGE_KEY)||"null");if(value&&value.version===1)return{necessary:true,analytics:value.analytics===true};}catch(error){console.warn("FD Cal privacy preferences could not be read:",error)}
 return null;
}
function savePrivacyPreferences(analytics){
 const value={version:1,necessary:true,analytics:analytics===true};
 try{localStorage.setItem(PRIVACY_STORAGE_KEY,JSON.stringify(value));return true}
 catch(error){console.warn("FD Cal privacy preferences could not be saved:",error);return false}
}
function initialiseGoogleTagQueue(){
 window.dataLayer=window.dataLayer||[];
 window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};
 if(googleTagQueueInitialised)return;
 window.gtag("js",new Date());
 window.gtag("consent","default",{analytics_storage:"denied",ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});
 googleTagQueueInitialised=true;
}
function applyAnalyticsConsent(allowAnalytics){
 initialiseGoogleTagQueue();
 const wasEnabled=analyticsEnabled;
 const consent=allowAnalytics===true;
 window.gtag("consent","update",{analytics_storage:consent?"granted":"denied",ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});
 analyticsEnabled=consent;
 if(!consent){
  if(typeof window.clarity==="function")window.clarity("consentv2",{analytics_Storage:"denied",ad_Storage:"denied"});
  return;
 }
 if(!googleTagManagerLoaded){
  const script=document.createElement("script");
  script.async=true;
  script.src="https://www.googletagmanager.com/gtm.js?id="+encodeURIComponent(GTM_CONTAINER_ID);
  script.dataset.fdCalAnalytics="true";
  document.head.append(script);
  googleTagManagerLoaded=true;
 }
 window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments)};
 window.clarity("consentv2",{analytics_Storage:"granted",ad_Storage:"denied"});
 if(!clarityLoaded){
  const script=document.createElement("script");
  script.async=true;
  script.src="https://www.clarity.ms/tag/"+CLARITY_PROJECT_ID;
  script.dataset.fdCalAnalytics="true";
  document.head.append(script);
  clarityLoaded=true;
 }
 if(!wasEnabled)window.gtag("event","page_view",{page_title:document.title,page_path:window.location.pathname});
}
function trackAnalyticsEvent(eventName){
 if(!analyticsEnabled||typeof window.gtag!=="function")return;
 window.gtag("event",eventName);
}
function setupPrivacyControls(){
 const banner=$("privacy-banner"),dialog=$("privacy-preferences-dialog"),analytics=$("privacy-analytics");
 const saved=readPrivacyPreferences();
 initialiseGoogleTagQueue();
 const closeDialog=()=>{dialog.hidden=true;$("open-privacy-preferences").focus()};
 const openDialog=()=>{const current=readPrivacyPreferences();analytics.checked=current?.analytics===true;dialog.hidden=false;analytics.focus()};
 const commit=allowAnalytics=>{
  if(!savePrivacyPreferences(allowAnalytics)){alert("Your preference could not be saved in this browser. Check site-storage permissions and try again.");return}
  applyAnalyticsConsent(allowAnalytics);
  banner.hidden=true;dialog.hidden=true;
 };
 if(!saved)banner.hidden=false;
 else if(saved.analytics)applyAnalyticsConsent(true);
 $("privacy-reject").addEventListener("click",()=>commit(false));
 $("privacy-accept").addEventListener("click",()=>commit(true));
 $("open-privacy-preferences").addEventListener("click",openDialog);
 $("privacy-close").addEventListener("click",closeDialog);
 $("privacy-dialog-reject").addEventListener("click",()=>commit(false));
 $("privacy-save").addEventListener("click",()=>commit(analytics.checked));
 dialog.addEventListener("click",event=>{if(event.target===dialog)closeDialog()});
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!dialog.hidden)closeDialog()});
}
function wire(){
 $("remove-custom-fees").onclick=()=>{S.customFees=[];renderCustomFees();markFormEdited();saveDraft()};
 $("clear-draft").addEventListener("click",clearSavedDraft);
 const companyBoxes=()=>[...$("finance-company-list").querySelectorAll("[data-company]:not(:disabled)")];
 $("include-finance-companies").addEventListener("change",syncCompanies);
 $("finance-company-list").addEventListener("change",event=>chooseCompanies([event.target],event.target.checked));
 $("select-all-companies").onclick=()=>{chooseCompanies(companyBoxes(),true);markFormEdited()};
 $("clear-all-companies").onclick=()=>{chooseCompanies(companyBoxes(),false);markFormEdited()};
 document.addEventListener("click",event=>{
  const tip=event.target.closest?.(".help-tip")||null;
  document.querySelectorAll('.help-tip[aria-expanded="true"]').forEach(openTip=>{
   if(openTip!==tip)openTip.setAttribute("aria-expanded","false");
  });
  if(tip)tip.setAttribute("aria-expanded",String(tip.getAttribute("aria-expanded")!=="true"));
 });
 document.addEventListener("keydown",event=>{
  if(event.key!=="Escape")return;
  const tip=document.querySelector('.help-tip[aria-expanded="true"]');
  if(tip){tip.setAttribute("aria-expanded","false");tip.focus();}
 });
 $("scenario-form").addEventListener("input",()=>{clearFieldErrors();err("");updateDateChipBounds();markFormEdited();saveDraft()});$("scenario-form").addEventListener("change",()=>{clearFieldErrors();err("");renderSimulationMode();updateDateChipBounds();markFormEdited();saveDraft()});$("scenario-form").addEventListener("click",saveDraft);
 $("add-account").onclick=()=>{syncAccounts();syncSchedules();addAccount()};$("accounts-list").onchange=e=>{if(e.target.name==="primary"){S.accounts.forEach(a=>a.primary=a.id===e.target.value);document.querySelectorAll(".account").forEach(card=>card.classList.toggle("is-consolidation",card.dataset.id===e.target.value))}if(e.target.matches("[data-bank]")){syncAccounts();syncSchedules();let a=S.accounts.find(x=>x.id===e.target.closest(".account").dataset.id);a.bank_id=e.target.value;a.label=S.banks[a.bank_id].name+" account";renderAccounts();renderSchedules()}};
 $("accounts-list").onclick=e=>{let button=e.target.closest("button[data-remove-account]");if(!button)return;let key=button.dataset.removeAccount,card=button.closest(".account");if(!card||card.classList.contains("is-removing"))return;syncAccounts();syncSchedules();animateRemoval(button,card,()=>{S.accounts=S.accounts.filter(a=>a.id!==key);S.inflows=S.inflows.filter(x=>x.account_id!==key);S.outflows=S.outflows.filter(x=>x.account_id!==key);if(S.accounts.length&&!S.accounts.some(a=>a.primary))S.accounts[0].primary=true;renderAccounts();renderSchedules();saveDraft()})};
 $("add-inflow").onclick=()=>{syncSchedules();addPlan("inflow")};$("add-outflow").onclick=()=>{syncSchedules();addPlan("outflow")};
 for(let kind of ["inflow","outflow"]){let list=$(kind+"s-list");list.onchange=e=>{if(e.target.matches("[data-type]")){let card=e.target.closest(".schedule");card.querySelectorAll("[data-recurring]").forEach(n=>n.hidden=e.target.value!=="recurring");card.querySelector("[data-scheduled]").hidden=e.target.value!=="scheduled"}};list.onclick=e=>{const addDate=e.target.closest("button[data-add-date]");if(addDate){syncSchedules();const card=addDate.closest(".schedule"),item=S[kind+"s"].find(x=>x.id===card?.dataset.id),picker=card?.querySelector("[data-date-entry]"),value=picker?.value,start=$("start-date").value,end=effectiveEndDate();if(!item||!value){err("Choose a date first.");return}if(value<start||value>end){err("Choose a date within the simulation period.");return}const dates=scheduleDates(item.dates);if(dates.includes(value)){err("That date has already been added.");return}dates.push(value);dates.sort();item.dates=dates.join(",");renderOne(kind);saveDraft();return}const removeDate=e.target.closest("button[data-remove-date]");if(removeDate){syncSchedules();const card=removeDate.closest(".schedule"),item=S[kind+"s"].find(x=>x.id===card?.dataset.id);if(!item)return;item.dates=scheduleDates(item.dates).filter(v=>v!==removeDate.dataset.removeDate).join(",");renderOne(kind);saveDraft();return}let button=e.target.closest("button[data-remove]");if(!button)return;let key=button.dataset.remove,card=button.closest(".schedule");if(!card||card.classList.contains("is-removing"))return;syncSchedules();animateRemoval(button,card,()=>{S[kind+"s"]=S[kind+"s"].filter(x=>x.id!==key);renderOne(kind);saveDraft()})}}
$("strategy-choice").addEventListener("change",()=>syncStrategySettings());$("continuous-pattern").addEventListener("change",()=>syncStrategySettings());
for(const field of ["simulation-mode","projection-period"])$(field).addEventListener("change",followPlanEnd);
$("start-date").addEventListener("change",()=>{if(simulationMode()!=="scoped")followPlanEnd()});$("unlimited-decision-cap").addEventListener("change",()=>{$("decision-cap").disabled=$("unlimited-decision-cap").checked;saveDraft()});syncStrategySettings();renderSimulationMode();
 $("scenario-form").onsubmit=async e=>{
  e.preventDefault();clearFieldErrors();err("");
  const status=$("simulation-status"),button=$("run"),cancelButton=$("cancel-run"),submissionId=++S.submissionSequence;cancelButton.hidden=true;
  console.info("[FD Cal][main] Simulation submitted", {submissionId, at:new Date().toISOString()});
  let requestId=null,computeStarted=false,elapsedMs=0;
  S.isPreparing=true;
  status.classList.remove("is-complete","is-success");status.hidden=false;
  try{
    const x=raw();
    if(!x.investment.start_date||(x.simulation.mode==="scoped"&&!x.investment.end_date))throw Error("Complete the dates required by the selected simulation mode.");
    if(x.simulation.mode==="goal"&&!(x.simulation.goal.target>0))throw Error("Goal amount must be greater than zero.");
    if(!S.accounts.length)throw Error("Add at least one account.");
    const startingCapital=Object.values(x.accounts).reduce((sum,account)=>sum+Number(account.balance||0),0);
    const plannedInflows=(x.inflows||[]).reduce((sum,inflow)=>sum+Number(inflow.amount||0),0);
    if(startingCapital+plannedInflows<=0)throw Error("No investable capital: enter a positive starting balance or add at least one inflow before running the simulation.");
    if(S.accounts.some(a=>!a.label))throw Error("Every account needs a label.");
    S.raw=x;
    button.classList.add("is-loading");button.textContent="Preparing your plan…";
    status.textContent=S.workerRunner.active
      ?"Preparing the updated scenario; the current computation continues until the new scenario is ready…"
      :"Loading bank rates and preparing the simulation…";
    await nextPaint();
    const options=await getOptions(scenarioBankIds(x,S.banks,S.index));
    if(submissionId!==S.submissionSequence)return;
    const c=validateConfiguration(x,{bankRegistry:S.banks,bankKeyById:S.keys,options,today:today()});
    c.bank_registry=S.banks;c.bank_dataset_registry=S.index;c.options_path="data/fd_options/fd_options.csv";
    const fingerprint=simulationFingerprint(c);
    trackAnalyticsEvent("simulation_start");
    requestId=++S.activeRunId;
    S.comparisonRunner.cancel("Superseded by a newer plan.");
    S.formEditedWhileRunning=false;$("simulation-edit-note").hidden=true;
    console.info("[FD Cal][main] Dispatching validated scenario to worker", {requestId,strategy:c.strategy,mode:c.simulation?.mode,accountCount:c.accounts?.length,optionCount:c.options?.length,fingerprintLength:fingerprint.length});
    const run=S.workerRunner.run(createWorkerPayload(c),fingerprint);
    console.info("[FD Cal][main] Worker runner response", {requestId,started:run.started,reused:run.reused,deduplicated:run.deduplicated,workerActive:!!S.workerRunner.active});
    S.isPreparing=false;
    cancelButton.hidden=!S.workerRunner.active;
    const strategyName=c.simulation.mode==="goal"?"the earliest goal date":c.simulation.mode==="continuous"?"the best repeating pattern":({gaml:"Absolute R+ search",greedy:"Greedy optimisation",gss:"GSS scoped planning"}[c.strategy]||c.strategy);
    if(run.reused){
      status.textContent="Using the completed result — scenario and bank-product data are unchanged.";
      elapsedMs=stopElapsedTimer();
    }else{
      status.textContent=run.deduplicated
        ?"This scenario is already being computed. Reusing the active run…"
        :"Computing "+strategyName+" in the background…";
      if(run.started){startElapsedTimer(true);computeStarted=true}
      else if(run.deduplicated)computeStarted=true;
      else stopElapsedTimer();
    }
    button.textContent=S.workerRunner.active?"Find updated plan":"Find my best plan";
    await nextPaint();
    console.info("[FD Cal][main] Awaiting worker result", {requestId,workerActive:!!S.workerRunner.active});
    const rawResult=await run.promise;
    console.info("[FD Cal][main] Worker promise resolved", {requestId,elapsedMs:Math.round(elapsedMs),valid:rawResult?.valid,bookingCount:rawResult?.bookings?.length});
    if(requestId!==S.activeRunId)return;
    elapsedMs=stopElapsedTimer()||elapsedMs;
    const result=rehydrateSimulationResult(rawResult,FDOption);
    const reported=configurationForReport(c,result),html=generateHtmlReport(result,reported);
    results(result,reported,html);
    compareOtherBanks(x,options,result,requestId);
    S.lastSimulationKey=fingerprint;
    status.textContent=run.reused
      ?"Completed result reused; no new computation was required."
      :"Simulation complete in "+elapsedLabel(elapsedMs)+".";
    trackAnalyticsEvent("simulation_complete");
    status.classList.add("is-complete","is-success");
    $("simulation-edit-note").hidden=!S.formEditedWhileRunning;
  }catch(ex){
    console.error("[FD Cal][main] Simulation submission failed", {submissionId,requestId,workerActive:!!S.workerRunner.active,errorName:ex?.name,errorMessage:ex?.message},ex);
    if(ex?.name==="AbortError"){status.textContent="Simulation cancelled.";status.classList.add("is-complete");cancelButton.hidden=true;return;}
    if(submissionId!==S.submissionSequence)return;
    if(requestId!==null&&requestId!==S.activeRunId)return;
    if(computeStarted)elapsedMs=stopElapsedTimer()||elapsedMs;
    status.textContent=computeStarted
      ?"Simulation failed after "+elapsedLabel(elapsedMs)+". Review the error below and try again."
      :"The scenario could not be prepared. Review the error below and try again.";
    status.classList.add("is-complete");
    $("simulation-edit-note").hidden=true;
    showError(ex.message||String(ex),safeSimulationError(ex));
  }finally{
    if(submissionId===S.submissionSequence){
      S.isPreparing=false;
      cancelButton.hidden=true;button.disabled=false;button.classList.remove("is-loading");
      button.textContent=S.workerRunner.active?"Find updated plan":"Find my best plan";
    }
  }
 };
 $("cancel-run").onclick=()=>{if(S.workerRunner.cancel("Cancelled by user."))$("simulation-status").textContent="Cancelling simulation…"};
 window.addEventListener("pagehide",()=>{S.workerRunner.cancel("Page is closing.");S.comparisonRunner.cancel("Page is closing.");stopElapsedTimer()},{once:true});
 $("export-config").onclick=()=>{try{exportRaw()}catch(e){err(e.message)}};$("import-config").onclick=()=>$("config-file").click();$("config-file").onchange=async e=>{let f=e.target.files?.[0];if(!f)return;try{let x=validateConfigurationShape(JSON.parse(await f.text()));if((x.strategy??"absolute")==="absolute")throw Error("Absolute R is CLI-only. Select Greedy or Absolute R+ in the CLI configuration before importing into the browser.");const options=await getOptions(scenarioBankIds(x,S.banks,S.index));validateConfiguration(x,{bankRegistry:S.banks,bankKeyById:S.keys,options,today:today()});applyConfig(x);saveDraft()}catch(ex){showError(ex.message||String(ex),"Import failed: "+(ex.message||String(ex)))}e.target.value=""};
}
setupPrivacyControls();
init();