import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { CaptureModule } from "../src/capture";

const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dist), "utf8")) as {
  chunks: { capture: string };
};
const captureScript = fileURLToPath(new URL(manifest.chunks.capture, dist));

test("viewport capture keeps fixed menus inside closed disclosures hidden", async ({ page }) => {
  await page.setContent(`
    <style>
      body { margin: 0; background: white }
      summary { width: 32px; height: 32px; list-style: none; background: lime }
      .menu { position: fixed; left: 100px; width: 32px; height: 32px; background: red }
      section { display: contents }
      .shown::details-content { content-visibility: visible }
    </style>
    <details><summary></summary><div class="menu"></div></details>
    <details open><summary></summary><div class="menu"></div></details>
    <details><summary></summary><section><div class="menu"></div></section></details>
    <details class="shown"><summary>More</summary><section><div class="menu"></div></section></details>
  `);
  await page.addScriptTag({ path: captureScript });
  const pixels = await page.evaluate(async () => {
    const { capture } = (window as unknown as { __pinwrenCapture: CaptureModule }).__pinwrenCapture;
    const sample = async (masks: string[]) => {
      const canvas = await capture("visible", masks);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Missing canvas context");
      const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
      return [pixel(16, 16), pixel(116, 48), pixel(116, 80), pixel(116, 112), pixel(116, 144)];
    };
    return { plain: await sample([]), masked: await sample([".menu"]) };
  });
  const white = [255, 255, 255, 255];
  const lime = [0, 255, 0, 255];
  const red = [255, 0, 0, 255];
  const gray = [161, 161, 170, 255];
  expect(pixels.plain).toEqual([lime, white, red, white, red]);
  expect(pixels.masked).toEqual([lime, white, gray, white, gray]);
  await expect(page.locator("details[open]")).toHaveCount(1);
});

test.describe("high-density displays", () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 480, height: 320 } });

  test("mask blocks stay on their fields", async ({ page }) => {
    await page.setContent(`
      <style>
        body { margin: 0; background: white }
        main { padding: 40px; min-height: 160px }
        input { display: block; width: 120px; height: 32px; padding: 0; border: 0 }
      </style>
      <main><input data-pinwren-mask></main>
    `);
    await page.addScriptTag({ path: captureScript });
    const samples = await page.evaluate(async () => {
      const { capture } = (window as unknown as { __pinwrenCapture: CaptureModule }).__pinwrenCapture;
      const results = [];
      for (const mode of ["visible", "full", "element"] as const) {
        const target = mode === "element" ? document.querySelector("main") : document.documentElement;
        if (!target) throw new Error("Missing target");
        for (const quality of ["standard", "low"] as const) {
          const canvas = await capture(mode, [], target, quality);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Missing canvas");
          const scale = canvas.width / target.getBoundingClientRect().width;
          const rgb = (x: number, y: number) =>
            Array.from(ctx.getImageData(x * scale, y * scale, 1, 1).data).slice(0, 3);
          results.push({ mode, quality, scale, field: rgb(60, 56), below: rgb(200, 112) });
        }
      }
      return results;
    });
    for (const { mode, quality, scale, field, below } of samples) {
      expect(scale, mode).toBe(quality === "low" ? 1 : 2);
      expect(field, mode).toEqual([161, 161, 170]);
      expect(below, mode).toEqual([255, 255, 255]);
    }
  });
});
