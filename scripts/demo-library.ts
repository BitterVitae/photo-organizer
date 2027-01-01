// 화면 확인용 가짜 보관함을 만든다. 실제 사진은 쓰지 않는다. 사용법: node scripts/demo-library.ts <빈 폴더>
import { cpSync, existsSync } from 'node:fs';
import { FakeLibrary, type FakeAsset } from '../backend/library/src/testing.ts';

const target = process.argv[2];
if (!target || existsSync(target)) throw new Error('아직 없는 폴더 경로를 주세요.');
const PLACES = [['대한민국', '강원도', '2024/2024 등산'], ['일본', '야마나시현', '2024/2024 여행 일본'], ['대한민국', '서울특별시', '2023/2023 전시']] as const;
const assets = Array.from({ length: 150 }, (_, i): FakeAsset => {
  const [country, province, album] = PLACES[i % PLACES.length]!;
  return { n: i + 1, utc: new Date(Date.UTC(2024, 4, 1 + Math.floor(i / 12), i % 12, i % 60)).toISOString(), local: i % 4 !== 0, lat: 37, lon: 127,
    labels: [[12, country], [10, province]], albums: [album] };
});
const made = new FakeLibrary(assets, { thumbnails: true });
cpSync(made.root, target, { recursive: true });
made.dispose();
console.log(`가짜 보관함 ${assets.length}장: ${target}`);
