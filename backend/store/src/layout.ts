import type { AlbumItem, AlbumLayout } from '@photo-organizer/api';
import { THEME_ALBUMS, THEMES } from '@photo-organizer/foundation';
import { folderName } from '@photo-organizer/library';

const year = (date: string) => date.slice(0, 4), month = (date: string) => `${date.slice(5, 7)}월`;

/** 기본 폴더 구성(결정 0003): 연도/카테고리/날짜와 이름. 모은 사건과 따로 볼 내용은 월별이다. */
export const yearCategoryLayout: AlbumLayout = {
  albumsFor({ category, title, startDate, endDate, collective, photoDate, theme }) {
    // 하루짜리는 사건의 날짜를, 여러 날이면 사진의 날짜를 쓴다.
    const day = startDate !== null && startDate === endDate ? startDate : photoDate;
    return [
      ...(day ? [[year(day), category.name, collective ? month(day) : `${day.slice(5)} ${folderName(title)}`]] : []),
      ...(photoDate && theme && THEME_ALBUMS.includes(theme) ? [[year(photoDate), THEMES[theme], month(photoDate)]] : []),
    ];
  },
};

/** 전략이 돌려준 이름을 앨범 경로로 바꾼다. 잘못된 구성으로 사진 앱과 폴더를 어지럽히지 않도록 여기서 멈춘다. */
export function albumPaths(layout: AlbumLayout, item: AlbumItem): string[] {
  return [...new Set(layout.albumsFor(item).map((names) => {
    if (names.length < 2 || !/^\d{4}$/.test(names[0]!)) throw new Error('폴더 구성 전략이 연도로 시작하지 않는 앨범을 만들었습니다.');
    return names.map(folderName).join('/');
  }))];
}
