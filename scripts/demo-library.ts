// 화면 확인용 가짜 보관함을 만든다. 실제 사진은 쓰지 않는다.
//   node scripts/demo-library.ts <새 폴더> [en]   en 이면 영어 Mac 처럼 장소와 장면 이름을 영어로 넣는다
import { cpSync, existsSync } from 'node:fs';
import { FakeLibrary, type FakeAsset } from '../backend/library/src/testing.ts';

const [target, language] = process.argv.slice(2), en = language === 'en';
if (!target || existsSync(target)) throw new Error('아직 없는 폴더 경로를 주세요.');
type Spot = { country: string; province: string; poi?: string; lat: number; lon: number };
const spot = (ko: [string, string, string?], english: [string, string, string?], lat: number, lon: number): Spot => { const [country, province, poi] = en ? english : ko; return { country, province, lat, lon, ...(poi ? { poi } : {}) }; };
const SEOUL = spot(['대한민국', '서울특별시'], ['South Korea', 'Seoul'], 37.56, 126.98), TOKYO = spot(['일본', '도쿄도'], ['Japan', 'Tokyo'], 35.68, 139.76);
const BUSAN = spot(['대한민국', '부산광역시'], ['South Korea', 'Busan'], 35.16, 129.16), SORAK = spot(['대한민국', '강원도', '설악산'], ['South Korea', 'Gangwon', 'Mount Seorak'], 38.12, 128.46);
const MUSEUM = spot(['대한민국', '서울특별시', '국립현대미술관'], ['South Korea', 'Seoul', 'National Museum of Modern Art'], 37.57, 126.98);
const assets: FakeAsset[] = [];
/** 하루에 count 장. scenes 는 사진 앱의 장면 이름, album 은 사진 앱에서 든 앨범이다. */
function day(date: string, place: Spot, count: number, scenes: [string, string][], album: [string, string]): void {
  for (let i = 0; i < count; i++) {
    const n = assets.length + 1, minutes = 10 * 60 + Math.floor((i * 8 * 60) / count), scene = scenes[i % (scenes.length || 1)];
    assets.push({ n, utc: new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - 9 * 60) * 60_000).toISOString(), local: n % 4 !== 0, lat: place.lat, lon: place.lon, albums: [`2026/${album[en ? 1 : 0]}`],
      labels: [[12, place.country], [10, place.province], ...(place.poi ? [[1, place.poi]] as [number, string][] : []), ...(scene ? [[1500, scene[en ? 1 : 0]]] as [number, string][] : [])] });
  }
}
const FOOD: [string, string] = ['음식', 'Food'], SEA: [string, string] = ['바다', 'Sea'], CITY: [string, string] = ['도시', 'City'];
for (let d = 1; d <= 24; d++) day(`2026-03-${String(d).padStart(2, '0')}`, SEOUL, 2, [FOOD, CITY], ['일상/03월', 'Daily life/03']);
for (const d of ['11', '12', '13']) day(`2026-04-${d}`, TOKYO, 14, [CITY, FOOD, SEA], [`해외여행/04-11 일본 여행/04-${d}`, `Trips abroad/04-11 Japan trip/04-${d}`]);
for (const d of ['06', '07']) day(`2026-05-${d}`, BUSAN, 10, [SEA, FOOD], [`국내여행/05-06 부산 여행/05-${d}`, `Domestic trips/05-06 Busan trip/05-${d}`]);
day('2026-05-23', SORAK, 12, [['하이킹', 'Hiking'], ['산', 'Mountain']], ['등산/05-23 설악산 등산', 'Hikes/05-23 Mount Seorak hike']);
day('2026-06-06', MUSEUM, 10, [['예술', 'Art'], ['박물관', 'Museum']], ['전시/06-06 국립현대미술관 전시', 'Exhibitions/06-06 National Museum of Modern Art exhibition']);
const made = new FakeLibrary(assets, { thumbnails: true });
cpSync(made.root, target, { recursive: true });
made.dispose();
console.log(`가짜 보관함 ${assets.length}장: ${target}`);
