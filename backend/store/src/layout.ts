import type { AlbumItem, AlbumLayout, LayoutPart, LayoutRule } from '@photo-organizer/api';
import { THEME_ALBUMS, THEMES, c, t } from '@photo-organizer/foundation';
import { folderName } from '@photo-organizer/library';

const year = (date: string) => date.slice(0, 4), month = (date: string) => c`${date.slice(5, 7)}월`;

/** 기본 폴더 구성(결정 0003): 연도/카테고리/날짜와 이름. 모은 사건과 따로 볼 내용은 월별이다. */
export const yearCategoryLayout: AlbumLayout = {
  albumsFor({ category, title, startDate, endDate, collective, photoDate, theme }) {
    // 하루짜리는 사건의 날짜를, 여러 날이면 사진의 날짜를 쓴다.
    const day = startDate !== null && startDate === endDate ? startDate : photoDate;
    return [
      ...(day ? [[year(day), category.name, collective ? month(day) : `${day.slice(5)} ${folderName(title)}`]] : []),
      ...(photoDate && theme && THEME_ALBUMS.includes(theme) ? [[year(photoDate), c(THEMES[theme]), month(photoDate)]] : []),
    ];
  },
};

/** 여러 날 사건도 앨범 하나로 모은다. 이름에는 시작일을 쓴다. */
export const eventLayout: AlbumLayout = {
  albumsFor: (item) => yearCategoryLayout.albumsFor(item.collective || item.startDate === null ? item : { ...item, endDate: item.startDate }),
};

/** 여러 날 사건은 사건 폴더 안에 날짜별 앨범을 둔다: 연도/카테고리/시작일과 이름/날짜. 해를 넘기면 시작한 해의 폴더에 모은다. */
export const nestedLayout: AlbumLayout = {
  albumsFor(item) {
    const { category, title, startDate, endDate, collective, photoDate } = item, [main, ...themes] = yearCategoryLayout.albumsFor(item);
    if (collective || !main || !photoDate || startDate === null || startDate === endDate) return yearCategoryLayout.albumsFor(item);
    const day = year(photoDate) === year(startDate) ? photoDate.slice(5) : photoDate;
    return [[year(startDate), category.name, `${startDate.slice(5)} ${folderName(title)}`, day], ...themes];
  },
};

/** 연도/월/카테고리. 사건 이름은 쓰지 않는다. */
export const monthLayout: AlbumLayout = {
  albumsFor: ({ category, photoDate, theme }) => photoDate ? [
    [year(photoDate), month(photoDate), category.name], ...(theme && THEME_ALBUMS.includes(theme) ? [[year(photoDate), month(photoDate), c(THEMES[theme])]] : []),
  ] : [],
};

/**
 * 사용자가 고른 단계로 만드는 구성. 사건 이름이 들어가면 그 사건은 시작한 해와 달에 모은다.
 * 일상처럼 모은 사건은 이름이 없으므로 그 자리에 카테고리나 월 가운데 빠진 것을 쓴다.
 */
export const customLayout = ({ levels, themes }: LayoutRule): AlbumLayout => ({
  albumsFor({ category, title, startDate, endDate, collective, photoDate, theme }) {
    const oneDay = startDate !== null && startDate === endDate;
    // 사건 이름 자리가 이미 날짜나 달을 나타내면 날짜 단계를 또 만들지 않는다.
    const dated = levels.includes('eventDay') || (levels.includes('event') && (collective || oneDay || startDate === null));
    const day = oneDay ? startDate : photoDate, base = !collective && levels.includes('event') ? startDate ?? photoDate : day;
    const level = (part: LayoutPart): string[] => {
      if (!base) return [];
      switch (part) {
        case 'category': return [category.name];
        case 'month': return [month(base)];
        case 'date': return dated || !day ? [] : [year(day) === year(base) ? day.slice(5) : day];
        default: return collective ? (!levels.includes('category') ? [category.name] : !levels.includes('month') ? [month(base)] : []) : [`${base.slice(5)} ${folderName(title)}`];
      }
    };
    // 날짜별로 나누는데 촬영일을 모르면 둘 앨범이 없다.
    const names = levels.includes('date') && !dated && !day ? [] : levels.flatMap(level);
    const at = (d: string, name: string) => levels[0] === 'month' ? [year(d), month(d), name] : [year(d), name, month(d)];
    return [...(base && names.length ? [[year(base), ...names]] : []), ...(themes && photoDate && theme && THEME_ALBUMS.includes(theme) ? [at(photoDate, c(THEMES[theme]))] : [])];
  },
});

/** 전략이 돌려준 이름을 앨범 경로로 바꾼다. 잘못된 구성으로 사진 앱과 폴더를 어지럽히지 않도록 여기서 멈춘다. */
export function albumPaths(layout: AlbumLayout, item: AlbumItem): string[] {
  return [...new Set(layout.albumsFor(item).map((names) => {
    if (names.length < 2 || !/^\d{4}$/.test(names[0]!)) throw new Error(t`폴더 구성 전략이 연도로 시작하지 않는 앨범을 만들었습니다.`);
    return names.map(folderName).join('/');
  }))];
}
