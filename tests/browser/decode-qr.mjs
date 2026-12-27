import jsQR from "jsqr";
import { PNG } from "pngjs";
import assert from "node:assert/strict";

export async function decodeQR(page) {
  const code = page.getByRole("img", { name: "QR code with your pay link" });
  const { width, height, data } = PNG.sync.read(await code.screenshot());
  const result = jsQR(new Uint8ClampedArray(data), width, height);
  assert.ok(result, "could not decode QR pixels at " + width + " × " + height);
  return result.data;
}
