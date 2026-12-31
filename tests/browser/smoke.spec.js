import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

// Record analytics requests and block them, so test runs never appear as real visits.
const ANALYTICS_HOST = /(^|\.)(googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|clarity\.ms)$/;
let analyticsRequests;
test.beforeEach(async ({ context }) => {
  analyticsRequests = [];
  await context.route(url => ANALYTICS_HOST.test(url.hostname), route => {
    analyticsRequests.push(new URL(route.request().url()).hostname);
    return route.abort();
  });
});

test("analytics loads only after the visitor allows it", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#privacy-banner")).toBeVisible();
  await page.locator("#privacy-reject").click();
  await page.reload();
  await expect(page.locator("#run")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(analyticsRequests).toEqual([]);

  await page.locator("#open-privacy-preferences").click();
  await page.locator("#privacy-analytics").check();
  await page.locator("#privacy-save").click();
  await expect.poll(() => [...new Set(analyticsRequests)].sort()).toEqual(["www.clarity.ms", "www.googletagmanager.com"]);
  // Tag Manager ignores commands that are not Arguments objects.
  const commands = await page.evaluate(() => window.dataLayer
    .filter(item => Object.prototype.toString.call(item) === "[object Arguments]")
    .map(item => [item[0], item[1]].filter(value => typeof value === "string").join(" ")));
  expect(commands).toEqual(expect.arrayContaining(["consent default", "consent update", "event page_view"]));
});

test("production web app loads and privacy preferences can be changed", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/web/");
  await expect(page).toHaveTitle(/FD Cal/);
  await expect(page.locator("#run")).toBeVisible();

  const banner = page.locator("#privacy-banner");
  await expect(banner).toBeVisible();
  await page.locator("#privacy-reject").click();

  await page.locator("#open-privacy-preferences").click();
  const dialog = page.locator("#privacy-preferences-dialog");
  await expect(dialog).toBeVisible();
  await page.locator("#privacy-analytics").check();
  await page.locator("#privacy-save").click();
  await expect(dialog).toBeHidden();

  const saved = await page.evaluate(() => JSON.parse(
    localStorage.getItem("fd-cal:privacy-preferences:v1")
  ));
  expect(saved).toMatchObject({ version: 1, necessary: true, analytics: true });

  await page.locator("#open-privacy-preferences").click();
  await expect(page.locator("#privacy-analytics")).toBeChecked();
  await page.locator("#privacy-close").click();
  expect(pageErrors).toEqual([]);
});

test("legal pages expose private contact details and can be navigated", async ({ page }) => {
  await page.goto("/web/");
  await page.getByRole("link", { name: "Privacy policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
  await expect(page.locator('a[href="mailto:a.n.r.fredrick@gmail.com"]')).toBeVisible();

  await page.getByRole("link", { name: /terms & conditions/i }).click();
  await expect(page.getByRole("heading", { name: "Terms & Conditions" })).toBeVisible();
  await expect(page.locator('a[href="mailto:a.n.r.fredrick@gmail.com"]')).toBeVisible();
});

test("dev preview is path-prefixed and marked noindex", async ({ page }) => {
  await page.goto("/FD-Calculator/dev/web/");
  await expect(page).toHaveTitle(/FD Cal/);
  await expect(page.locator(".dev-preview-banner")).toContainText("DEV PREVIEW");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href", "https://aaron-fredrick.github.io/FD-Calculator/dev/web/"
  );
});

test("mobile viewport renders without document-level horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/web/");
  await expect(page.locator("#run")).toBeVisible();
  await expect(page.locator("#accounts-list .account")).not.toHaveClass(/is-entering/);
  const dimensions = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const rect = selector => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { width: Math.round(box.width), scrollWidth: element.scrollWidth };
    };
    const offenders = [...document.querySelectorAll("body *")].filter(element => {
      const box = element.getBoundingClientRect();
      return box.right > viewport + 1 && !element.closest(".rail") &&
        !["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(element).overflowX);
    }).map(element => ({
      tag: element.tagName.toLowerCase(),
      id: element.id,
      className: typeof element.className === "string" ? element.className : "",
      right: Math.round(element.getBoundingClientRect().right)
    }));
    return {
      viewport,
      main: rect("main"),
      content: rect(".content"),
      form: rect("#scenario-form"),
      offenders,
      internalOverflow: [...document.querySelector(".content").querySelectorAll("*")]
        .filter(element => element.scrollWidth > element.clientWidth + 1)
        .map(element => ({
          tag: element.tagName.toLowerCase(), id: element.id,
          className: typeof element.className === "string" ? element.className : "",
          width: element.clientWidth, scrollWidth: element.scrollWidth,
          overflowX: getComputedStyle(element).overflowX
        })).slice(0, 20)
    };
  });
  // The section rail is intentionally horizontally scrollable; main content is not.
  expect(dimensions.main.width).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.content.scrollWidth, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.content.width + 1);
  expect(dimensions.form.scrollWidth).toBeLessThanOrEqual(dimensions.content.width + 1);
  expect(dimensions.offenders).toEqual([]);
});

test("keyboard focus and reduced-motion preferences are respected", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/web/");
  await page.keyboard.press("Tab");

  const focus = await page.evaluate(() => {
    const element = document.activeElement;
    return {
      tag: element?.tagName ?? "",
      name: element?.getAttribute("aria-label") || element?.textContent?.trim() || element?.getAttribute("title") || ""
    };
  });
  expect(focus.tag).not.toBe("BODY");
  expect(focus.name.length).toBeGreaterThan(0);

  const scrollBehavior = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
  expect(scrollBehavior).toBe("auto");
  await expect(page.locator("#accounts-list .account")).not.toHaveClass(/is-entering/);
});

test("a default scenario runs and produces an independently openable HTML report", async ({ page, context }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/web/");
  await expect(page.locator("#run")).toBeVisible();
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  await page.locator("#accounts-list [data-balance]").fill("1000000");
  await page.locator("#strategy-choice").selectOption("greedy");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 25_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#download-report").click(),
  ]);
  const reportPath = await download.path();
  expect(reportPath).toBeTruthy();
  const reportHtml = await readFile(reportPath, "utf8");

  const reportPage = await context.newPage();
  await reportPage.setContent(reportHtml, { waitUntil: "load" });
  await expect(reportPage.locator("body")).toContainText("Investment simulation report");
  await reportPage.evaluate(() => {
    const details = document.createElement("details");
    details.className = "collapsible-table print-stress-case";
    details.innerHTML = '<summary>Long-label print stress case</summary><div class="table-wrap"><table><thead><tr><th scope="col">Bank and product</th><th scope="col">Rate source</th><th scope="col">Eligibility conditions</th><th scope="col">Payout terms</th></tr></thead><tbody><tr><td></td><td></td><td></td><td></td></tr></tbody></table></div>';
    const cells = details.querySelectorAll("tbody td");
    cells[0].textContent = "Bank product label ".repeat(18);
    cells[1].textContent = "https://example.invalid/rate-source/".repeat(10);
    cells[2].textContent = "Eligibility and minimum-deposit conditions ".repeat(16);
    cells[3].textContent = "Monthly interest payout at each scheduled interval ".repeat(14);
    document.body.append(details);
  });
  const tableSemantics = await reportPage.evaluate(() => ({
    tablesWithoutColumnHeaders: [...document.querySelectorAll("table")]
      .filter(table => !table.querySelector("thead th[scope=col]")).length
  }));
  expect(tableSemantics.tablesWithoutColumnHeaders).toBe(0);

  await reportPage.setViewportSize({ width: 320, height: 800 });
  const screenOverflow = await reportPage.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    offenders: [...document.querySelectorAll("body *")].map(element => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName.toLowerCase(),
        id: element.id,
        className: typeof element.className === "string" ? element.className : "",
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        overflowX: getComputedStyle(element).overflowX
      };
    }).filter(item => item.right > document.documentElement.clientWidth + 1)
      .slice(0, 20)
  }));
  expect(screenOverflow.documentWidth, JSON.stringify(screenOverflow)).toBeLessThanOrEqual(screenOverflow.viewportWidth + 1);

  await reportPage.emulateMedia({ media: "print" });
  expect(await reportPage.evaluate(() => window.matchMedia("print").matches)).toBe(true);
  const printTableLayout = await reportPage.evaluate((downloadedHtml) => {
    const details = document.querySelector("details.print-stress-case");
    const tableWrap = details?.querySelector(".table-wrap");
    const table = tableWrap?.querySelector("table");
    const rect = element => element ? {
      width: element.getBoundingClientRect().width,
      scrollWidth: element.scrollWidth,
      minWidth: getComputedStyle(element).minWidth,
      boxSizing: getComputedStyle(element).boxSizing
    } : null;
    return {
      tableWrapDisplay: tableWrap ? getComputedStyle(tableWrap).display : "missing",
      tableMinWidth: table ? getComputedStyle(table).minWidth : "missing",
      tableWidth: table ? table.getBoundingClientRect().width : 0,
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      body: rect(document.body),
      appShell: rect(document.querySelector(".app-shell")),
      main: rect(document.querySelector("main")),
      details: rect(details),
      tableWrap: rect(tableWrap),
      tableComputed: table ? {
        width: getComputedStyle(table).width,
        maxWidth: getComputedStyle(table).maxWidth,
        layout: getComputedStyle(table).tableLayout,
        display: getComputedStyle(table).display,
        overflowWrap: getComputedStyle(table).overflowWrap
      } : null,
      cells: table ? [...table.querySelectorAll("th,td")].slice(0,8).map(cell => ({
        width: cell.getBoundingClientRect().width,
        minWidth: getComputedStyle(cell).minWidth,
        maxWidth: getComputedStyle(cell).maxWidth,
        whiteSpace: getComputedStyle(cell).whiteSpace,
        overflowWrap: getComputedStyle(cell).overflowWrap,
        wordBreak: getComputedStyle(cell).wordBreak
      })) : [],
      reportTableWidths: [...document.querySelectorAll("main .collapsible-table .table-wrap table")]
        .map(item => item.getBoundingClientRect().width),
      styleTail: document.querySelector("style")?.textContent.slice(-1200) ?? "no style",
      headHtml: document.head.innerHTML.slice(0, 1800),
      stylesheetCount: document.styleSheets.length,
      printRules: [...document.styleSheets].flatMap(sheet => {
        try { return [...sheet.cssRules].filter(rule => rule.cssText.includes("table-layout") || rule.cssText.includes("word-break")); }
        catch { return []; }
      }).map(rule => rule.cssText),
      downloadedHtmlHead: downloadedHtml.slice(0, 2200),
      pageUrl: location.href,
      pageTitle: document.title,
      readyState: document.readyState
    };
  }, reportHtml);
  expect(printTableLayout.tableWrapDisplay).toBe("block");
  expect(printTableLayout.tableMinWidth).toBe("0px");
  expect(printTableLayout.tableWidth, JSON.stringify(printTableLayout)).toBeLessThanOrEqual(printTableLayout.viewportWidth + 1);
  await expect(reportPage.locator("body")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("scenario data is only rendered where Clarity session replay masks it", async ({ page }) => {
  // Every place, outside a masked region, where the page exposes one of the values.
  const exposed = values => page.evaluate(needles => {
    const found = [];
    for (const element of document.querySelectorAll("body *")) {
      const ownText = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.data).join(" ");
      const masked = element.closest("[data-clarity-mask]") !== null;
      for (const needle of needles) {
        if (!masked && (ownText.includes(needle) || element.outerHTML.split(">")[0].includes(needle))) {
          found.push(needle + " in unmasked <" + element.tagName.toLowerCase() + " id=" + element.id + ">");
        }
        // Clarity records these attributes unchanged even inside a masked region.
        for (const name of ["min", "max", "class", "id", "name", "style"]) {
          if (element.getAttribute(name)?.includes(needle)) found.push(needle + " in " + name);
        }
      }
    }
    return found;
  }, values);

  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  const start = await page.locator("#start-date").inputValue();
  const end = await page.locator("#end-date").inputValue();
  await page.locator("#accounts-list [data-label]").fill("Zebra savings");
  await page.locator("#accounts-list [data-balance]").fill("1234567");
  await page.locator("#add-outflow").click();
  await page.locator("#outflows-list [data-name]").fill("Quokka rent");
  await page.locator("#outflows-list [data-amount]").fill("1000");
  const values = ["Zebra", "Quokka", "1234567", "1,234,567", "2001-01-01", start, end];

  // This error quotes the name the user typed.
  await page.locator("#outflows-list [data-start]").fill("2001-01-01");
  await page.locator("#run").click();
  await expect(page.locator("#error")).toContainText("Quokka");
  expect(await exposed(values)).toEqual([]);
  await page.locator("#outflows-list [data-type]").selectOption("scheduled");

  // The picker has no min/max, so adding a date must enforce the period itself.
  await page.locator("#outflows-list [data-date-entry]").fill("2001-01-01");
  await page.locator("#outflows-list [data-add-date]").click();
  await expect(page.locator("#error")).toContainText("within the simulation period");
  await page.locator("#outflows-list [data-date-entry]").fill(end);
  await page.locator("#outflows-list [data-add-date]").click();
  await expect(page.locator("#outflows-list .date-chip")).toHaveCount(1);

  await page.locator("#strategy-choice").selectOption("greedy");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator("#metrics")).toContainText("1,234,567");
  expect(await exposed(values)).toEqual([]);
});

test("finance companies are off by default, can be chosen, and are remembered", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  const include = page.locator("#include-finance-companies"), choice = page.locator("#finance-company-choice");
  await expect(include).not.toBeChecked();
  await expect(choice).toBeHidden();
  await expect(page.locator("#accounts-list [data-bank] option[value=LK_LB_FINANCE]")).toHaveCount(0);

  await include.check();
  await expect(page.locator("#finance-company-count")).toHaveText("28 of 28 selected");
  await page.locator("#finance-company-choice .disclosure summary").click();
  await expect(page.locator("#finance-company-list input:checked")).toHaveCount(28);
  await expect(page.locator("#finance-company-list input:disabled")).toHaveCount(2);
  await page.locator("#clear-all-companies").click();
  await expect(page.locator("#finance-company-count")).toHaveText("0 of 28 selected");
  await page.getByRole("checkbox", { name: "LB Finance PLC" }).check();

  await page.reload();
  await expect(include).toBeChecked();
  await expect(page.locator("#finance-company-count")).toHaveText("1 of 28 selected");
  await page.locator("#accounts-list [data-balance]").fill("500000");
  await page.locator("#run").click();
  await expect(page.locator("#plan-summary")).toContainText("This plan uses LB Finance PLC.", { timeout: 45000 });
  await expect(page.locator("#error")).toBeHidden();
});

test("importing a scenario keeps its schedules, dates, fees and limits", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  const [first, second] = await page.locator("#accounts-list [data-bank] option:not([disabled])")
    .evaluateAll(options => options.map(option => option.value));
  const customFees = [{ from_bank_id: first, to_bank_id: second, amount: 999 }];
  const draft = () => page.evaluate(() => Object.assign({}, ...Object.keys(localStorage)
    .filter(key => key.startsWith("fd-cal:draft:v2:")).map(key => JSON.parse(localStorage.getItem(key)))));
  await page.locator("#config-file").setInputFiles({
    name: "scenario.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      strategy: "greedy",
      investment: { start_date: "2027-01-01", end_date: "investment_start+1y" },
      accounts: { a: { bank_id: first, balance: 500000 }, b: { bank_id: second, balance: 300000 } },
      consolidation_account_id: "a",
      inflows: [{ amount: 1000, account_id: "a", interval: "14d" }],
      outflows: [{ amount: 500, account_id: "a", interval: "1m", start_date: "investment_start+3m" }],
      transfer_fees: { custom_fees: customFees },
      gaml_settings: { max_local_branches: null }
    }))
  });
  await expect(page.locator("#accounts-list .account")).toHaveCount(2);
  await expect(page.locator("#error")).toBeHidden();
  await expect(page.locator("#custom-fees")).toContainText("LKR 999.00");

  const check = async () => {
    const saved = await draft();
    expect(saved.investment).toEqual({ start_date: "2027-01-01", end_date: "2028-01-01" });
    expect(saved.inflows[0]).toMatchObject({ interval: "14d", start_date: "2027-01-15", end_date: "2028-01-01" });
    expect(saved.outflows[0]).toMatchObject({ interval: "1m", start_date: "2027-04-01" });
    expect(saved.transfer_fees.custom_fees).toEqual(customFees);
    expect(saved.gaml_settings.max_local_branches).toBeNull();
  };
  await check();
  await page.reload();
  await expect(page.locator("#accounts-list .account")).toHaveCount(2);
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 25_000 });
  await check();

  await page.locator("#remove-custom-fees").click();
  await expect(page.locator("#custom-fees")).toBeHidden();
  expect((await draft()).transfer_fees.custom_fees).toEqual([]);
});

test("an account can be limited to eFDs only, and explains when its bank has none", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  const products = value => page.locator('#accounts-list [data-products][value="' + value + '"]');
  await expect(products("standard")).toBeChecked();
  await page.locator("#accounts-list [data-bank]").selectOption("LK_COMMERCIAL_BANK_OF_CEYLON");
  await page.locator("#accounts-list [data-balance]").fill("500000");
  await products("efd").check();
  await page.locator("#strategy-choice").selectOption("greedy");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 30_000 });

  await page.reload();
  await expect(products("efd")).toBeChecked();
  await page.locator("#accounts-list [data-bank]").selectOption("LK_PEOPLES_BANK");
  await page.locator("#run").click();
  await expect(page.locator("#error")).toContainText("Account “People's Bank account” has no compatible FD products. It is set to eFDs only");
});

test("a savings goal finds a date, and the scenario survives a reload", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  await page.locator("#accounts-list [data-balance]").fill("1000000");
  await page.locator("#add-inflow").click();
  await page.locator("#inflows-list [data-amount]").fill("10000");
  const scopedEnd = await page.locator("#end-date").inputValue();
  await expect(page.locator("#inflows-list [data-end]")).toHaveValue(scopedEnd);

  await page.locator("#simulation-mode").selectOption("goal");
  await expect(page.locator("#end-date")).toBeHidden();
  await expect(page.locator("#accounts-list .account")).toContainText("Goal account");
  await expect(page.locator("#inflows-list [data-end]")).not.toHaveValue(scopedEnd);
  await page.locator("#strategy-choice").selectOption("gss");
  await page.locator("#goal-target").fill("1100000");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator("#plan-summary")).toContainText("You could reach LKR 1,100,000.00 on");
  await expect(page.locator("#metrics")).toContainText("Time to goal");

  await page.reload();
  await expect(page.locator("#simulation-mode")).toHaveValue("goal");
  await expect(page.locator("#goal-target")).toHaveValue("1100000");
  await page.locator("#simulation-mode").selectOption("scoped");
  await expect(page.locator("#end-date")).toBeVisible();
  await expect(page.locator("#inflows-list [data-end]")).toHaveValue(await page.locator("#end-date").inputValue());
  expect(pageErrors).toEqual([]);
});

test("ongoing growth shows the best repeating pattern", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#accounts-list .account")).toHaveCount(1);
  await page.locator("#accounts-list [data-balance]").fill("1000000");
  await page.locator("#simulation-mode").selectOption("continuous");
  await expect(page.locator("#strategy-choice")).toBeHidden();
  await expect(page.locator("#continuous-pattern")).toBeVisible();
  await page.locator("#projection-period").selectOption("5y");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator("#result-period")).toContainText("Repeat:");
  await expect(page.locator("#metrics")).toContainText("Yearly return");
  await page.reload();
  await expect(page.locator("#simulation-mode")).toHaveValue("continuous");
  await expect(page.locator("#projection-period")).toHaveValue("5y");
});

test("the theme follows the device, can be chosen, and is kept on every page and in the report", async ({ page, context }) => {
  const theme = target => target.evaluate(() => ({
    name: document.documentElement.dataset.theme,
    background: getComputedStyle(document.body).backgroundColor
  }));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/web/");
  expect((await theme(page)).name).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(async () => (await theme(page)).name).toBe("dark");
  const dark = await theme(page);

  await page.locator("#theme-choice").selectOption("light");
  const light = await theme(page);
  expect(light.name).toBe("light");
  expect(light.background).not.toBe(dark.background);
  await page.reload();
  await expect(page.locator("#theme-choice")).toHaveValue("light");
  expect(await theme(page)).toEqual(light);

  await page.locator("#privacy-reject").click();
  await page.locator("#accounts-list [data-balance]").fill("500000");
  await page.locator("#strategy-choice").selectOption("greedy");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 30_000 });
  const [report] = await Promise.all([context.waitForEvent("page"), page.locator("#open-report").click()]);
  await report.waitForLoadState();
  expect((await theme(report)).name).toBe("light");
  await report.locator("#theme-choice").selectOption("dark");
  expect((await theme(report)).name).toBe("dark");

  await page.goto("/web/privacy.html");
  expect((await theme(page)).name).toBe("light");
});

test("the result says what to do and when, and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/web/");
  await page.locator("#privacy-reject").click();
  await page.locator("#accounts-list [data-balance]").fill("500000");
  await page.locator("#run").click();
  await expect(page.locator("#results")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator("#simulation-edit-note")).toBeHidden();
  const plan = page.locator("#plan-summary");
  await expect(plan).toContainText("you could have");
  await expect(plan.locator(".plan-value")).toContainText(/^LKR [\d,]+\.\d\d$/);
  await expect(plan.locator(".plan-steps li").first()).toContainText(/Open a .+ with [\d,]+\.\d\d/);
  expect(await plan.locator(".ladder-bar").count()).toBeGreaterThan(0);
  const key = page.locator("#metrics .metric.is-key").first();
  const background = () => key.evaluate(node => getComputedStyle(node).backgroundColor);
  await page.mouse.move(0, 0);
  const resting = await background();
  await key.hover();
  await page.waitForTimeout(400);
  expect(await background()).toBe(resting);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("the result says what it compared and what other banks would change", async ({ page }) => {
  await page.goto("/web/");
  await page.locator("#privacy-reject").click();
  await page.locator("[data-balance]").first().fill("1000000");
  await page.locator("#run").click();
  await expect(page.locator(".plan-scope")).toContainText("This plan compares FDs at Bank of Ceylon only.");
  await expect(page.locator("#bank-comparison")).toContainText(/could leave you with LKR [\d,.]+ more/, { timeout: 25000 });
  await expect(page.locator("#run")).toHaveText("Find my best plan");
});

test("the rates page filters, sorts and keeps the amount out of the address", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/web/");
  await page.locator("#privacy-reject").click();
  await page.locator(".topbar").getByRole("link", { name: "Rates" }).click();
  await expect(page.locator("#rates-count")).toContainText(/Best FD from each of \d+ places/);
  const returns = () => page.locator("#rates-body td:nth-child(4)").allInnerTexts().then(list => list.map(parseFloat));
  const best = await returns();
  expect(best).toEqual(best.toSorted((a, b) => b - a));

  await page.getByRole("radio", { name: "Banks", exact: true }).check();
  await expect(page.locator("#rates-body")).not.toContainText("Finance company");
  await page.getByLabel("Interest paid").selectOption("monthly");
  await expect(page.locator("#rates-body tr").first()).toContainText("a month");
  await page.getByLabel("Your deposit (LKR)").fill("777000");
  await expect(page.locator("#rates-note")).toContainText("LKR 777,000");
  expect(page.url()).toContain("payout=monthly&place=bank");
  expect(page.url()).not.toContain("777");

  await page.getByRole("button", { name: "Bank or company" }).click();
  await expect(page.locator("th[aria-sort=ascending]")).toContainText("Bank or company");
  await page.reload();
  await expect(page.getByLabel("Interest paid")).toHaveValue("monthly");
  await page.getByLabel("Your deposit (LKR)").fill("1");
  await expect(page.locator("#rates-count")).toHaveText("No FDs match");
  expect(errors).toEqual([]);

  await page.reload();
  await expect(page.locator("#rates-body tr").first()).toBeVisible();
  // Fonts differ between devices, so check with a wide one too.
  for (const font of ["", "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }"]) {
    if (font) await page.addStyleTag({ content: font });
    for (const width of [320, 375, 621, 851, 961, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "at " + width).toBeLessThanOrEqual(0);
    }
  }
});

test("the common questions page links to every answer and fits every screen", async ({ page }) => {
  await page.goto("/web/");
  await page.locator("#privacy-reject").click();
  await page.locator(".intro").getByRole("link", { name: "Read common questions" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Common questions");
  const questions = await page.locator(".questions-jump li a").evaluateAll(links => links.map(link => [link.hash.slice(1), link.textContent]));
  expect(questions).toEqual(await page.locator("article").evaluateAll(list => list.map(item => [item.id, item.querySelector("h3").textContent])));

  // The sticky header must not cover what a visitor jumps to. Phones and tablets link to topics only.
  for (const [width, name, target] of [
    [320, "Choosing an FD", "#choosing-questions h2"], [621, "Choosing an FD", "#choosing-questions h2"],
    [961, "Can I take my money out early?", "#early h3"], [1280, "Can I take my money out early?", "#early h3"],
  ]) {
    await page.setViewportSize({ width, height: 740 });
    await page.locator(".questions-jump").getByRole("link", { name }).click();
    await expect.poll(() => page.evaluate(selector => {
      const top = document.querySelector(selector).getBoundingClientRect().top;
      return top >= document.querySelector(".topbar").getBoundingClientRect().bottom && top < innerHeight / 2;
    }, target), "at " + width).toBe(true);
  }
  for (const font of ["", "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }"]) {
    if (font) await page.addStyleTag({ content: font });
    for (const width of [320, 375, 621, 961, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "at " + width).toBeLessThanOrEqual(0);
    }
  }
  await page.getByRole("link", { name: "See monthly FDs" }).click();
  await expect(page.getByLabel("Interest paid")).toHaveValue("monthly");
});

test("every page has the same header, which fits every screen", async ({ page }) => {
  const pages = [["", "Planner"], ["rates.html", "Rates"], ["questions.html", "Questions"], ["privacy.html", null], ["terms.html", null]];
  for (const [path, current] of pages) {
    await page.goto("/web/" + path);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveText(["Planner", "Rates", "Questions", "Docs"]);
    await expect(nav.locator("[aria-current=page]")).toHaveText(current ? [current] : []);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeInViewport();
    for (const font of ["", "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }"]) {
      if (font) await page.addStyleTag({ content: font });
      for (const width of [1280, 1000, 860, 621, 375, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path + " at " + width).toBeLessThanOrEqual(0);
      }
    }
  }
});

test("search limits stay folded, and open when one of them is wrong", async ({ page }) => {
  await page.goto("/web/");
  await expect(page.locator("#catalog-status")).toContainText("loaded");
  await expect(page.locator("#beam-width")).toBeHidden();
  await page.getByText("Search limits", { exact: true }).click();
  await page.locator("#beam-width").fill("0");
  await page.getByText("Search limits", { exact: true }).click();
  await expect(page.locator("#beam-width")).toBeHidden();
  await page.locator("#run").click();
  await expect(page.locator("#beam-width")).toBeFocused();
});
