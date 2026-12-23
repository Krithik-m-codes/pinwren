import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { CaptureModule } from "../src/capture";

test("viewport capture keeps fixed menus inside closed disclosures hidden", async ({ page }) => {
  const dist = new URL("../dist/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", dist), "utf8")) as {
    chunks: { capture: string };
  };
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
  await page.addScriptTag({ path: fileURLToPath(new URL(manifest.chunks.capture, dist)) });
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
