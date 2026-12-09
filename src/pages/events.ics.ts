// Subscribable iCalendar feed of upcoming events with confirmed dates (EventItem.editions).
import type { APIRoute } from "astro";
import { brand } from "../brand";
import { events } from "../data/events";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (iso: string) => iso.replace(/-/g, "");
const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
// RFC 5545: lines are at most 75 octets; continuation lines start with a space.
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export const GET: APIRoute = () => {
  const host = new URL(brand.url).host;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${brand.name}//Events//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${brand.name} events`)}`,
    `X-WR-CALDESC:${esc(`Rallies, races and gatherings for ${brand.marque} owners, from ${brand.url}/events/`)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:P1D",
    "X-PUBLISHED-TTL:P1D",
  ];
  for (const e of events) {
    for (const ed of e.editions ?? []) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:${e.slug}-${ed.start}@${host}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(ed.start)}`,
        `DTEND;VALUE=DATE:${ymd(nextDay(ed.end))}`,
        `SUMMARY:${esc(e.name)}`,
        `LOCATION:${esc(e.where)}`,
        `DESCRIPTION:${esc(`${e.summary}\n\nOfficial site: ${e.url}\nMore: ${brand.url}/events/#${e.slug}`)}`,
        `URL:${brand.url}/events/#${e.slug}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", { headers: { "Content-Type": "text/calendar; charset=utf-8" } });
};
