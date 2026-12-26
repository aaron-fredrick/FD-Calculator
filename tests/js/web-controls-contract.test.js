import test from "node:test";
import { escapeHtml } from "../../src/web/escape-html.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../src/web/app.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../../src/web/index.html", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../src/web/styles.css", import.meta.url), "utf8");

test("consolidation uses one account-card radio selector with selected-card styling", () => {
  assert.match(app, /name="primary"/);
  assert.match(app, /is-consolidation/);
  assert.match(styles, /\.account\.is-consolidation/);
  assert.doesNotMatch(page, /id="consolidation-account"/);
  assert.doesNotMatch(app, /\$\("consolidation-account"\)/);
});

test("specific-date cash flows use a bounded date picker and removable entries", () => {
  assert.match(app, /data-date-entry type="date"/);
  assert.doesNotMatch(app, /input\.m(?:in|ax)=|data-date-entry[^>]*\sm(?:in|ax)=/, "min/max would expose plan dates to Clarity");
  assert.match(app, /data-add-date/);
  assert.match(app, /data-remove-date/);
  assert.match(app, /Add one or more dates with the date picker/);
  assert.match(app, /value<start\|\|value>end/);
  assert.match(app, /String\(x\.dates\)\.split\(","\)/);
  assert.match(styles, /\.date-chip-list/);
});

test("browser search defaults are finite and unlimited modes are explicit", () => {
  assert.match(page, /id="decision-cap"[^>]*value="10000"/);
  assert.match(page, /id="time-limit-seconds"[^>]*value="30"/);
  assert.match(page, /id="unlimited-decision-cap"/);
  assert.match(page, /id="cancel-run"/);
  assert.match(app, /time_limit_ms:Number\(\$\("time-limit-seconds"\)\.value\)\*1000/);
});

test("HTML output encoding protects imported account IDs without changing their data value", () => {
  const payload = "\"><img src=x onerror=alert(1)>&'";
  assert.equal(
    escapeHtml(payload),
    "&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&amp;&#39;"
  );
  assert.match(app, /data-id=\"'\+esc\(a\.id\)\+'/);
  assert.match(app, /value=\"'\+esc\(a\.id\)\+'/);
  assert.match(app, /data-remove-account=\"'\+esc\(a\.id\)\+'/);
});

test("selected bank cards disclose catalogue source status and review date", () => {
  assert.match(app, /function bankDisclosure\(bankId\)/);
  assert.match(app, /getDatasetFreshness\(entry\.dataset_reviewed_at\)\.label/);
  assert.match(app, /data-bank-source/);
  assert.match(app, /class="bank-source-disclosure" data-bank-source/);
  assert.match(styles, /\.account-fields\{[^}]*align-items:stretch/);
  assert.match(styles, /\.bank-source-disclosure\{grid-column:1\/-1/);
  assert.match(app, /c\.bank_dataset_registry=S\.index/);
  assert.match(page, /Secondary sources and missing review dates may be stale/);
});


test("unlimited expanded states uses a compact checkbox control", () => {
  assert.match(page, /<label class="toggle"><input id="unlimited-decision-cap" type="checkbox"><span>Unlimited expanded states<\/span><\/label>/);
  assert.match(styles, /#strategy label\.toggle\s*\{[^}]*display:flex/s);
  assert.match(styles, /#strategy label\.toggle input\[type="checkbox"\]\s*\{[^}]*width:16px/s);
  assert.match(styles, /#strategy label\.toggle input\[type="checkbox"\]\s*\{[^}]*min-height:0/s);
});


test("inline validation errors are programmatically associated and cleaned up safely", () => {
  assert.match(app, /note\.id="field-error-"\+\(\+\+fieldErrorSequence\)/);
  assert.match(app, /el\.setAttribute\("aria-describedby",describedBy\.join\(" "\)\)/);
  assert.match(app, /const noteIds=new Set\(notes\.map\(note=>note\.id\)\.filter\(Boolean\)\)/);
  assert.match(app, /filter\(id=>id&&!noteIds\.has\(id\)\)/);
  assert.match(app, /el\.removeAttribute\("aria-describedby"\)/);
});


test("help tips expose accessible names and support pointer, keyboard and touch disclosure", () => {
  assert.match(page, /<button class="help-tip" type="button" aria-label="Help:/);
  assert.match(app, /<button class="help-tip" type="button" aria-label="Help:/);
  assert.doesNotMatch(page, /class="help-tip"[^>]*role="img"/);
  assert.match(app, /document\.addEventListener\("click",event=>/);
  assert.match(app, /aria-expanded/);
  assert.match(app, /event\.key!=="Escape"/);
  assert.match(styles, /\.help-tip\[aria-expanded="true"\]::after/);
});


test("users can delete the browser-local draft without the form click handler recreating it", () => {
  assert.match(page, /id="clear-draft"/);
  assert.match(page, /id="draft-storage-status"/);
  assert.match(page, /Draft saved locally in this browser/);
  assert.match(app, /function clearSavedDraft\(event\)/);
  assert.match(app, /event\.stopPropagation\(\)/);
  assert.match(app, /window\.confirm\(/);
  assert.match(app, /localStorage\.removeItem\(STORAGE_KEY\)/);
  assert.match(app, /addEventListener\("click",clearSavedDraft\)/);
});


test("regions that show scenario data are masked from Clarity session replay", () => {
  for (const id of ["scenario-form", "error", "results"]) {
    assert.match(page, new RegExp('<[a-z]+ id="' + id + '"[^>]*\\sdata-clarity-mask="true"'), id + " must be masked");
  }
  assert.doesNotMatch(page + app, /data-clarity-unmask/);
});

test("Google analytics is loaded only after explicit consent and sends no scenario data", () => {
  assert.match(page, /id="privacy-banner"/);
  assert.match(page, /id="open-privacy-preferences"/);
  assert.match(page, /id="privacy-analytics"/);
  assert.match(page, /Strictly necessary storage/);
  assert.match(page, /Analytics \(Google\)/);
  assert.match(page, /does not currently set its own cookies/);
  assert.match(app, /fd-cal:privacy-preferences:v1/);
  assert.match(app, /GTM_CONTAINER_ID="GTM-TNC567R4"/);
  assert.match(app, /analytics_storage:"denied"/);
  assert.match(app, /analytics_storage:consent\?"granted":"denied"/);
  assert.match(app, /if\(!analyticsEnabled\|\|typeof window\.gtag!=="function"\)return/);
  assert.match(app, /script\.src="https:\/\/www\.googletagmanager\.com\/gtm\.js\?id="/);
  assert.match(app, /window\.gtag\("event","page_view"/);
  assert.match(app, /trackAnalyticsEvent\("simulation_start"\)/);
  assert.match(app, /trackAnalyticsEvent\("simulation_complete"\)/);
  assert.match(app, /setupPrivacyControls\(\);\s*init\(\)/);
  assert.doesNotMatch(app, /privacy-customise/, "removed consent action must not leave a null event-listener binding");
  assert.match(app, /\$\("open-privacy-preferences"\)\.addEventListener\("click",openDialog\)/);
  assert.doesNotMatch(page, /googletagmanager\.com\/gtm\.js/);
  assert.doesNotMatch(app, /gtag\("event",[^)]*(?:raw\(|balance|cashflow|account)/i);
  assert.match(app, /CLARITY_PROJECT_ID="zb1y50hjaw"/);
  assert.match(app, /analytics_Storage:"granted",ad_Storage:"denied"/);
  assert.match(app, /analytics_Storage:"denied",ad_Storage:"denied"/);
  assert.match(app, /script\.src="https:\/\/www\.clarity\.ms\/tag\/"\+CLARITY_PROJECT_ID/);
  assert.match(page, /It is loaded only after you allow analytics/);
  assert.match(page, /Microsoft Clarity/);
  for (const legalPage of ["privacy.html", "terms.html"]) {
    const html = readFileSync(new URL("../../src/web/" + legalPage, import.meta.url), "utf8");
    assert.match(html, /fd-cal:privacy-preferences:v1/);
    assert.match(html, /GTM-TNC567R4/);
    assert.match(html, /zb1y50hjaw/);
    assert.match(html, /analytics_Storage:"granted",ad_Storage:"denied"/);
    assert.match(html, /analytics_storage:"denied"/);
  }

});
