// Generates an illustration with OpenAI gpt-image-2.5-flare.
// Usage: node scripts/generate-image.mjs <out.jpg|out.png> "<prompt>" [size] [quality]
// The API key comes from OPENAI_API_KEY, or from ~/.openai-key. A .jpg output is converted with
// macOS sips (quality 85). Blog images go in src/assets/generated/<slot>.jpg; the site labels
// anything in that folder as AI-generated.
import { readFile, writeFile, unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const [out, prompt, size = "1536x1024", quality = "medium"] = process.argv.slice(2);
if (!out || !prompt) {
  console.error('usage: node scripts/generate-image.mjs <out.jpg> "<prompt>" [size] [quality]');
  process.exit(2);
}
const key = process.env.OPENAI_API_KEY || (await readFile(join(homedir(), ".openai-key"), "utf8").catch(() => "")).trim();
if (!key) throw new Error("No OpenAI key: set OPENAI_API_KEY or create ~/.openai-key");

// House style: photorealistic, no badges, logos, number plates or text, which the model gets wrong.
const style =
  " Photorealistic editorial photograph, natural light, shallow depth of field, 3:2 landscape framing." +
  " No logos, no badges, no brand names, no readable number plates, no text or watermarks anywhere in the image.";
const res = await fetch("https://api.openai.com/v1/images/generations", {
  method: "POST",
  headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  body: JSON.stringify({ model: "gpt-image-2.5-flare", prompt: prompt + style, size, quality }),
});
if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
const json = await res.json();
const png = Buffer.from(json.data[0].b64_json, "base64");
if (out.endsWith(".jpg")) {
  const tmp = `${out}.tmp.png`;
  await writeFile(tmp, png);
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", tmp, "--out", out], { stdio: "ignore" });
  await unlink(tmp);
} else {
  await writeFile(out, png);
}
console.log(out, JSON.stringify(json.usage ?? {}));
