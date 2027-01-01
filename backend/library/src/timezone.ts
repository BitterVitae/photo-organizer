import { readFileSync } from 'node:fs';
import { ANALYSIS, LANGUAGES, LIBRARY } from '@photo-organizer/foundation';

/** 시각을 현지 기준으로 맞추는 데 쓰는 값. utcMs 는 찍은 순간, tzSeconds 는 카메라가 적은 시간대다. */
export type TimedPhoto = { id: string; utcMs: number; tzSeconds: number; lat: number | null; lon: number | null; country: string | null; camera: string | null; /** 받은 사진이 아니라 이 보관함의 주인이 찍은 것 */ own: boolean };
type Zone = { name: string; lat: number; lon: number };

/** 나라 이름(사진 앱이 적은 말)별 시간대. macOS 에 든 표만 읽는다. */
let table: Map<string, Zone[]> | undefined;
function zonesOf(country: string): Zone[] {
  if (!table) {
    const byCode = new Map<string, Zone[]>();
    let text = '';
    try { text = readFileSync(LIBRARY.zoneTable, 'utf8'); } catch { /* 표가 없으면 카메라가 적은 시간대를 그대로 쓴다. */ }
    for (const line of text.split('\n')) {
      const [code, at, name] = line.split('\t'), m = /^([+-]\d+)([+-]\d+)$/.exec(at ?? '');
      if (line.startsWith('#') || !code || !m || !name || (LIBRARY.minorZones as readonly string[]).includes(name)) continue;
      byCode.set(code, [...(byCode.get(code) ?? []), { name, lat: degrees(m[1]!, 2), lon: degrees(m[2]!, 3) }]);
    }
    for (const { country: code, ...zone } of text ? LIBRARY.moreZoneCities : []) byCode.set(code, [...(byCode.get(code) ?? []), zone]);
    table = new Map();
    for (const language of Object.keys(LANGUAGES)) for (const style of ['long', 'short'] as const) {
      const names = new Intl.DisplayNames(language, { type: 'region', style });
      for (const [code, zones] of byCode) table.set(names.of(code) ?? code, zones);
    }
  }
  return table.get(country) ?? [];
}
/** ±DDMM, ±DDDMMSS 꼴 */
function degrees(text: string, whole: number): number {
  const d = text.slice(1), value = Number(d.slice(0, whole)) + Number(d.slice(whole, whole + 2)) / 60 + Number(d.slice(whole + 2) || 0) / 3600;
  return text[0] === '-' ? -value : value;
}
const clocks = new Map<string, Intl.DateTimeFormat>();
function offsetAt(zone: string, utcMs: number): number {
  const clock = clocks.get(zone) ?? new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  clocks.set(zone, clock);
  const part = Object.fromEntries(clock.formatToParts(utcMs).map((p) => [p.type, Number(p.value)]));
  return Math.round((Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute, part.second) - utcMs) / 1000);
}

/** 촬영지 근처에서 쓰는 시간대면 카메라가 적은 것을 믿는다. 아니면 그 나라에서 가장 가까운 도시의 시간대다. 모르면 null */
function placeOffset(p: TimedPhoto): number | null {
  if (p.lat === null || p.lon === null || p.country === null) return null;
  const rad = Math.PI / 180, zones = zonesOf(p.country).map((z) => {
    const h = Math.sin((z.lat - p.lat!) * rad / 2) ** 2 + Math.cos(p.lat! * rad) * Math.cos(z.lat * rad) * Math.sin((z.lon - p.lon!) * rad / 2) ** 2;
    return { km: 12742 * Math.asin(Math.min(1, Math.sqrt(h))), offset: offsetAt(z.name, p.utcMs) };
  });
  if (zones.length === 0) return null;
  return zones.some((z) => z.offset === p.tzSeconds && (zones.length === 1 || z.km <= LIBRARY.zoneTrustKm)) ? p.tzSeconds : zones.reduce((a, b) => (b.km < a.km ? b : a)).offset;
}

type Known = { ms: number; offset: number };
/** 앞뒤로 시간대를 아는 사진을 따른다. 둘이 다르면 이동하는 날이라 아주 가까울 때만 따른다. */
function follow(known: readonly Known[], ms: number): number | null {
  let low = 0, high = known.length;
  while (low < high) { const mid = (low + high) >> 1; if (known[mid]!.ms <= ms) low = mid + 1; else high = mid; }
  const sides = [known[low - 1], known[low]].filter((k) => k !== undefined), gap = (k: Known) => Math.abs(k.ms - ms);
  const near = sides.sort((a, b) => gap(a) - gap(b))[0], hours = sides.length === 2 && sides[0]!.offset !== sides[1]!.offset ? ANALYSIS.inferHours : ANALYSIS.inferAbroadHours;
  return near && gap(near) <= hours * 3_600_000 ? near.offset : null;
}

/**
 * 사진마다 찍은 곳의 시간대(초). 해외에서 카메라의 시간대를 바꾸지 않으면 시각과 날짜가 밀린다.
 * 나라가 적히지 않은 사진은 같은 카메라로 가까운 때에 찍은 사진을, 카메라도 모르면(메신저로 받은 사진, 캡처) 그때 주인이 찍은 사진을 따른다.
 */
export function localOffsets(photos: readonly TimedPhoto[]): Map<string, number> {
  const out = new Map<string, number>(), groups = new Map<string, Known[]>(), cameraOf = (p: TimedPhoto) => `${p.camera}|${p.tzSeconds}`, OWNER = '';
  const add = (key: string, k: Known) => { const list = groups.get(key); if (list) list.push(k); else groups.set(key, [k]); };
  for (const p of [...photos].sort((a, b) => a.utcMs - b.utcMs)) {
    const offset = placeOffset(p);
    if (offset === null) continue;
    out.set(p.id, offset);
    if (p.camera !== null) add(cameraOf(p), { ms: p.utcMs, offset });
    if (p.own) add(OWNER, { ms: p.utcMs, offset });
  }
  for (const p of photos) if (!out.has(p.id)) out.set(p.id, (p.country === null ? follow(groups.get(p.camera === null ? OWNER : cameraOf(p)) ?? [], p.utcMs) : null) ?? p.tzSeconds);
  return out;
}
