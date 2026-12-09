#!/usr/bin/env node
// Builds public/gpx/<slug>.gpx for every trail listed in src/data/routes.json.
//
// routes.json: { "<slug>": { "waypoints": [[lat, lng], ...], "note": "Start → End, via X", "routedKm": 47.3 } }
// The first and last waypoints are the start and end; the ones between are via-points that keep
// the router on the right road. Each route is sent to the public OSRM demo server (max 1 request
// a second, responses cached), the full road geometry is written as a GPX 1.1 track, and the
// routed distance is written back to routes.json as routedKm.
//
// Usage: node scripts/build-gpx.mjs [slug ...]
//   OSRM_CACHE=<dir>  where to cache OSRM responses (default: <os tmpdir>/osrm-cache)
//   OSRM_URL=<base>   router base URL (default: https://router.project-osrm.org)
// Works under Node 23+ (built-in TypeScript stripping) or Bun.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const routesPath = join(root, "src/data/routes.json");
const outDir = join(root, "public/gpx");
const cacheDir = process.env.OSRM_CACHE || join(tmpdir(), "osrm-cache");
const osrm = (process.env.OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");

const { brand } = await import(join(root, "src/brand.ts"));
const { europe } = await import(join(root, "src/data/trails-europe.ts"));
const { world } = await import(join(root, "src/data/trails-world.ts"));
const trails = new Map([...europe, ...world].map((t) => [t.slug, t]));

const routes = JSON.parse(await readFile(routesPath, "utf8"));
const only = process.argv.slice(2);
await mkdir(outDir, { recursive: true });
await mkdir(cacheDir, { recursive: true });

let lastRequest = 0;
async function route(waypoints) {
  const coords = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(";");
  const url = `${osrm}/route/v1/driving/${coords}?overview=full&geometries=geojson&continue_straight=true`;
  const file = join(cacheDir, createHash("sha1").update(url).digest("hex") + ".json");
  if (existsSync(file)) return JSON.parse(await readFile(file, "utf8"));
  const wait = lastRequest + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
  const res = await fetch(url, { headers: { "User-Agent": "trail-gpx-builder/1.0" } });
  const data = await res.json();
  if (data.code !== "Ok") throw new Error(`OSRM ${res.status} ${data.code}: ${data.message ?? ""}`);
  await writeFile(file, JSON.stringify(data));
  return data;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pt = ([lng, lat]) => `lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"`;

// "Start → End, via X" gives the names of the start and end points.
function endNames(note, name) {
  const [from, rest = ""] = String(note ?? "").split("→");
  const to = rest.split(/,|\(|;/)[0].trim();
  return [from.trim() || `${name} start`, to || `${name} end`];
}

function gpx(trail, r, geometry) {
  const link = `${brand.url}/trails/${trail.slug}/`;
  const [startName, endName] = endNames(r.note, trail.name);
  const loop = startName === endName;
  const first = geometry[0];
  const last = geometry[geometry.length - 1];
  const wpts = loop
    ? `  <wpt ${pt(first)}><name>${esc(startName)} (start and finish)</name></wpt>\n`
    : `  <wpt ${pt(first)}><name>${esc(startName)} (start)</name></wpt>\n  <wpt ${pt(last)}><name>${esc(endName)} (finish)</name></wpt>\n`;
  const rtepts = r.waypoints
    .map(([lat, lng], i) => {
      const label = i === 0 ? startName : i === r.waypoints.length - 1 ? endName : `Via ${i}`;
      return `    <rtept lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"><name>${esc(label)}</name></rtept>`;
    })
    .join("\n");
  const trkpts = geometry.map((c) => `      <trkpt ${pt(c)}/>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="${esc(brand.name)}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${esc(trail.name)}</name>
    <desc>${esc(`${trail.aka}. ${r.note ?? ""}`.trim())}</desc>
    <author><name>${esc(brand.name)}</name></author>
    <link href="${esc(link)}"><text>${esc(`${trail.name} on ${brand.name}`)}</text></link>
  </metadata>
${wpts}  <rte>
    <name>${esc(trail.name)}</name>
    <link href="${esc(link)}"><text>${esc(brand.name)}</text></link>
${rtepts}
  </rte>
  <trk>
    <name>${esc(trail.name)}</name>
    <desc>${esc(r.note ?? "")}</desc>
    <link href="${esc(link)}"><text>${esc(brand.name)}</text></link>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

// Shortest distance in km from a point to the route geometry (sampled at its vertices).
function nearestKm(geometry, lat, lng) {
  const rad = Math.PI / 180;
  let best = Infinity;
  for (const [x, y] of geometry) {
    const dLat = (y - lat) * rad;
    const dLng = (x - lng) * rad * Math.cos(lat * rad);
    best = Math.min(best, 6371 * Math.hypot(dLat, dLng));
  }
  return best;
}

let failed = 0;
for (const [slug, r] of Object.entries(routes)) {
  if (only.length && !only.includes(slug)) continue;
  const trail = trails.get(slug);
  if (!trail) {
    console.warn(`skip ${slug}: no such trail on ${brand.name}`);
    continue;
  }
  try {
    const data = await route(r.waypoints);
    const best = data.routes[0];
    const geometry = best.geometry.coordinates;
    r.routedKm = Math.round(best.distance / 100) / 10;
    await writeFile(join(outDir, `${slug}.gpx`), gpx(trail, r, geometry));
    const ratio = r.routedKm / trail.lengthKm;
    const off = nearestKm(geometry, trail.lat, trail.lng);
    const flags = [ratio < 0.75 || ratio > 1.25 ? "LENGTH" : "", off > 3 ? "KEYPOINT" : ""].filter(Boolean);
    console.log(`${flags.length ? "!" : " "} ${slug}: ${r.routedKm} km (trail ${trail.lengthKm} km), key point ${off.toFixed(1)} km off ${flags.join(" ")}`);
  } catch (e) {
    failed++;
    console.error(`x ${slug}: ${e.message}`);
  }
}

// One waypoint per line keeps routes.json readable and its diffs small.
const json = JSON.stringify(routes, null, 2).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, "[$1, $2]");
await writeFile(routesPath, json + "\n");
if (failed) process.exit(1);
