import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("documentation analytics is consent-gated and shared across every VitePress route", () => {
  const theme = read("docs/.vitepress/theme/index.ts");
  const component = read("docs/.vitepress/theme/components/DocsAnalyticsConsent.vue");
  const privacy = read("src/web/privacy.html");

  assert.match(theme, /DocsAnalyticsConsent/);
  assert.match(theme, /layout-bottom/);
  assert.match(component, /fd-cal:privacy-preferences:v1/);
  assert.match(component, /analytics_storage: 'denied'/);
  assert.match(component, /if \(!allow\) return/);
  assert.match(component, /dataLayer!\.push\(arguments\)/, "Tag Manager ignores gtag commands pushed as arrays");
  assert.doesNotMatch(component, /dataLayer!?\.push\(args\)/);
  assert.match(component, /script\.src = `https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=/);
  assert.match(component, /clarity\.ms\/tag/);
  assert.match(component, /page_path: window\.location\.pathname/);
  assert.match(component, /watch\(\(\) => route\.path/);
  assert.doesNotMatch(component, /searchTerm|queryText|location\.search/);
  assert.match(component, /VPLocalSearchBox[^\n]*setAttribute\('data-clarity-mask', 'true'\)/);
  assert.match(component, /observe\(document\.body, \{ childList: true \}\)/);
  assert.ok(
    component.indexOf("observe(document.body") < component.indexOf("if (choice === true) applyConsent(true)"),
    "the search box must be watched before Clarity can load",
  );
  assert.doesNotMatch(component, /classList\.add\('clarity-mask'\)/, "Clarity ignores this class");
  assert.match(component, /A little insight\. Your choice\./);
  assert.match(component, /What we collect/);
  assert.match(component, /No Thanks/);
  assert.match(component, /Allow analytics/);
  assert.match(privacy, /Documentation pages also use the same optional analytics preference/);
  assert.match(privacy, /Standalone generated reports do not load analytics/);
});

test("small web notices and metric blocks do not render as nested cards", () => {
  const css = read("src/web/styles.css");
  assert.match(css, /\.hint,[\s\S]*?\.catalog-status-mobile\s*\{\s*border: 0/);
  assert.match(css, /\.legal-page \.legal-callout/);
});

// Regression coverage is kept in this focused contract test.
