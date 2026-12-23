import { expect, test, type Locator, type Page } from "@playwright/test";
import type { PinwrenApi } from "../src/loader";
import { mockApi } from "./mock";

const intro = "Fields are visible. Use “Hide” to cover sensitive areas before sending.";

async function init(page: Page, manualFieldMasking: boolean) {
  await page.goto("/?noAuto");
  await page.addScriptTag({ url: "/widget.js" });
  await page.evaluate((manual) => {
    const api = (window as unknown as { Pinwren: PinwrenApi }).Pinwren;
    api.init({ projectKey: "pk_test", endpoint: location.origin, manualFieldMasking: manual });
  }, manualFieldMasking);
  await expect(page.locator("pinwren-root .launcher")).toBeVisible();
}

const openBug = (page: Page) =>
  page.evaluate(() => (window as unknown as { Pinwren: PinwrenApi }).Pinwren.open("bug"));

async function checkFields(canvas: Locator, visible: boolean) {
  const pixels = await canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext("2d");
    if (!ctx) throw new Error("Missing canvas");
    return Array.from({ length: 7 }, (_, i) =>
      Array.from(ctx.getImageData(20, 36 + i * 40, 1, 1).data).slice(0, 3),
    );
  });
  const block = [161, 161, 170];
  const field = visible ? [0, 255, 0] : block;
  expect(pixels).toEqual([field, field, block, block, block, block, [255, 255, 255]]);
}

for (const setting of ["true", "false", "", "yes", "api", "api-string", "default", "privacy-off"]) {
  test(`manual field masking set to ${setting || "a bare attribute"}`, async ({ page }) => {
    await mockApi(page, {
      widget: { privacyMode: setting !== "privacy-off" },
      capture: { maskSelectors: [".custom"] },
    });
    await page.goto("/?noAuto");
    await page.evaluate((value) => {
      document.body.innerHTML = `
        <style>
          body { margin: 0; padding: 20px; background: white }
          main > * { display: block; margin: 0 0 8px; padding: 0; border: 0; width: 120px; height: 32px; background: lime }
        </style>
        <main>
          <input type="search"><select><option></option></select>
          <input type="password"><input autocomplete="cc-number">
          <div data-pinwren-mask></div><div class="custom"></div>
          <div data-pinwren-ignore></div>
        </main>`;
      const script = document.createElement("script");
      script.src = "/widget.js";
      if (value === "api" || value === "api-string" || value === "privacy-off") {
        script.onload = () => {
          const api = (window as unknown as { Pinwren: PinwrenApi }).Pinwren;
          const manualFieldMasking = value === "api-string" ? ("true" as unknown as boolean) : true;
          api.init({ projectKey: "pk_test", endpoint: location.origin, manualFieldMasking });
        };
      } else {
        script.dataset.project = "pk_test";
        if (value !== "default") script.dataset.manualFieldMasking = value;
      }
      document.head.append(script);
    }, setting);
    await expect(page.locator("pinwren-root .launcher")).toBeVisible();
    await openBug(page);
    const dlg = page.getByRole("dialog", { name: "Report a bug" });
    const canvas = dlg.locator(".ed canvas");
    const manual = setting === "api" || setting === "true";
    await expect(canvas).toBeVisible();
    await checkFields(canvas, manual || setting === "privacy-off");
    await expect(dlg.getByText(intro, { exact: true })).toHaveCount(manual ? 1 : 0);
    if (!manual) return;

    await dlg.getByRole("button", { name: "Full page", exact: true }).click();
    await expect(dlg.getByRole("button", { name: "Full page", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await checkFields(canvas, true);
    await dlg.getByRole("button", { name: "Add screenshot" }).click();
    await page.getByRole("menuitem", { name: "Visible area" }).click();
    const annotate = page.getByRole("dialog", { name: "Annotate screenshot" });
    await checkFields(annotate.locator(".ed canvas"), true);
    await expect(annotate.getByRole("button", { name: "Hide", exact: true })).toBeEnabled();
  });
}

test("a manual draft stays separate when automatic masking resumes", async ({ page }) => {
  await mockApi(page, { widget: { privacyMode: true } });
  await init(page, true);
  await openBug(page);
  const field = page.getByLabel("Describe the bug");
  await field.fill("Manual draft");
  await page.keyboard.press("Escape");
  await expect(page.locator("pinwren-root .toast")).toContainText("Draft saved");
  // Confirm the draft can be read before navigating away.
  await openBug(page);
  await expect(page.getByRole("alertdialog", { name: "Resume your bug report?" })).toBeVisible();
  await init(page, false);
  await openBug(page);
  await expect(field).toHaveValue("");
  await init(page, true);
  await openBug(page);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(field).toHaveValue("Manual draft");
});

test("comment screenshots still mask ordinary fields in manual mode", async ({ page }) => {
  const mock = await mockApi(page, { widget: { privacyMode: true }, capture: { screenshotOnComment: true } });
  await init(page, true);
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.style.cssText = "position:fixed;left:20px;top:20px;width:120px;height:32px;background:lime";
    document.body.append(input);
    (window as unknown as { Pinwren: PinwrenApi }).Pinwren.open("page");
  });
  const composer = page.getByRole("dialog", { name: "New comment" });
  await composer.getByRole("textbox", { name: "Your comment" }).fill("With a picture");
  await composer.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => mock.items.length, { timeout: 15_000 }).toBe(1);
  const { screenshot } = mock.items[0]?.payload as { screenshot: string };
  const pixel = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) throw new Error("Missing canvas");
    ctx.drawImage(image, 0, 0);
    return Array.from(ctx.getImageData(60, 36, 1, 1).data).slice(0, 3);
  }, screenshot);
  // Allow for lossy WebP encoding.
  for (const [i, channel] of pixel.entries())
    expect(Math.abs(channel - (i === 2 ? 170 : 161))).toBeLessThan(12);
});

for (const chunk of ["editor", "capture"]) {
  test(`manual mode offers text reports without screenshots when ${chunk} fails`, async ({ page }) => {
    const mock = await mockApi(page, { widget: { privacyMode: true } });
    await page.route(`**/widget-${chunk}.*.js`, (route) => route.abort());
    await init(page, true);
    await openBug(page);
    const dlg = page.getByRole("dialog", { name: "Report a bug" });
    await expect(dlg.getByText(/No screenshot .* the report will be sent without one/)).toBeVisible();
    await expect(dlg.getByText(intro)).toHaveCount(0);
    await expect(dlg.getByRole("button", { name: "Capture with screen share" })).toHaveCount(0);
    await expect(dlg.getByRole("button", { name: "Full page", exact: true })).toBeDisabled();
    await expect(dlg.getByRole("button", { name: "Add screenshot" })).toBeDisabled();
    await dlg.getByLabel("Describe the bug").fill("Text only");
    await dlg.getByRole("button", { name: "Send report" }).click();
    await expect.poll(() => mock.items.length).toBe(1);
    expect(mock.items[0]?.payload).not.toHaveProperty("screenshot");
  });
}
