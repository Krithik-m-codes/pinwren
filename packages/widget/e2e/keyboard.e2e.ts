import { expect, type Page, test } from "@playwright/test";
import { mockApi } from "./mock";

type Fixture = { testShadow: ShadowRoot; Pinwren: { open(mode: string): void } };

async function open(page: Page, mode?: "bug" | "page" | "panel") {
  await mockApi(page, { closedShadow: true });
  await page.goto("/");
  await page.waitForFunction(() => (window as Partial<Fixture>).testShadow?.querySelector(".launcher"));
  const root = await page.evaluateHandle(() => (window as unknown as Fixture).testShadow);
  expect(await root.evaluate((s) => s.mode)).toBe("closed");
  if (mode) await page.evaluate((m) => (window as unknown as Fixture).Pinwren.open(m), mode);
  return root;
}

test("report fields receive the letters bound to screenshot tools", async ({ page }) => {
  const root = await open(page, "bug");
  await page.waitForFunction((s) => s.querySelector(".ed canvas"), root);
  const tool = () => root.evaluate((s) => s.querySelector(".ed canvas")?.getAttribute("data-tool"));
  const initial = await tool();
  for (const field of [
    ".desc",
    "input[maxlength='200']",
    "input[autocomplete='name']",
    "input[type='email']",
  ]) {
    await root.evaluate((s, selector) => s.querySelector<HTMLElement>(selector)?.focus(), field);
    await page.keyboard.press("Shift+KeyP");
    await page.keyboard.type("ortal-roaphtnbc");
    expect(
      await root.evaluate((s, selector) => s.querySelector<HTMLInputElement>(selector)?.value, field),
    ).toBe("Portal-roaphtnbc");
    expect(await tool()).toBe(initial);
  }
});

for (const attachment of [false, true]) {
  test(`text labels keep typing and Escape in the ${attachment ? "attachment" : "report"} editor`, async ({
    page,
  }) => {
    const root = await open(page, "bug");
    await page.waitForFunction((s) => s.querySelector(".ed canvas"), root);
    if (attachment) {
      await page.waitForFunction((s) => s.querySelector(".sh-add:enabled"), root);
      await root.evaluate((s) => s.querySelector<HTMLButtonElement>(".sh-add")?.click());
      await page.keyboard.press("Enter");
    } else {
      await root.evaluate((s) => s.querySelector<HTMLButtonElement>("[data-sev]")?.focus());
    }
    const selector = attachment ? ".sh-ann .ed canvas" : ".ed canvas";
    const handle = await page.waitForFunction(([s, sel]) => s.querySelector<HTMLCanvasElement>(sel), [
      root,
      selector,
    ] as const);
    const canvas = handle.asElement();
    if (!canvas) throw new Error("Missing editor canvas");
    await page.keyboard.press("t");
    expect(await canvas.evaluate((el) => el.dataset.tool)).toBe("text");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Editor canvas is hidden");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction((s) => s.activeElement?.matches(".ed-text"), root);
    await page.keyboard.type("portal");
    expect(await root.evaluate((s) => s.querySelector<HTMLInputElement>(".ed-text")?.value)).toBe("portal");
    await page.keyboard.press("Escape");
    expect(await root.evaluate((s) => s.querySelector(".ed-text") === null)).toBe(true);
    expect(await canvas.evaluate((el) => el.isConnected)).toBe(true);
  });
}

test("typing b and c in a comment leaves the composer open", async ({ page }) => {
  const root = await open(page, "page");
  await page.waitForFunction((s) => s.activeElement?.matches("textarea"), root);
  await page.keyboard.type("abc");
  expect(await root.evaluate((s) => s.querySelector("textarea")?.value)).toBe("abc");
});

test("the picker leaves mode keys and cursor movement to the sidebar search field", async ({ page }) => {
  const root = await open(page, "panel");
  const selector = ".panel input[type=search]";
  await page.waitForFunction((s) => s.querySelector(".panel input[type=search]"), root);
  await page.evaluate(() => (window as unknown as Fixture).Pinwren.open("comment"));
  await root.evaluate((s, sel) => s.querySelector<HTMLInputElement>(sel)?.focus(), selector);
  await page.keyboard.type("re");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("a");
  expect(await root.evaluate((s, sel) => s.querySelector<HTMLInputElement>(sel)?.value, selector)).toBe(
    "rae",
  );
  const picking = () => root.evaluate((s) => !!s.querySelector(".shield"));
  expect(await picking()).toBe(true);
  await page.keyboard.press("Escape");
  expect(await picking()).toBe(false);
});

test("page inputs keep their letters and the launcher still accepts shortcuts", async ({ page }) => {
  const root = await open(page);
  await page.locator("#email").pressSequentially("abc");
  await expect(page.locator("#email")).toHaveValue("abc");
  await root.evaluate((s) => s.querySelector<HTMLButtonElement>(".launcher")?.focus());
  await page.keyboard.press("b");
  await page.waitForFunction((s) => s.querySelector(".desc"), root);
});

test("picker shortcuts still work on buttons and links", async ({ page }) => {
  const root = await open(page);
  await root.evaluate((s) => s.querySelector<HTMLButtonElement>(".launcher")?.focus());
  await page.keyboard.press("c");
  const region = () =>
    root.evaluate((s) => s.querySelector(".mode:last-child")?.getAttribute("aria-checked"));
  await page.keyboard.press("r");
  expect(await region()).toBe("true");
  await page.keyboard.press("e");
  expect(await region()).toBe("false");
  await page.locator("#shop-link").focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  expect(await root.evaluate((s) => !!s.querySelector(".composer"))).toBe(true);
  expect(new URL(page.url()).hash).toBe("");
});
