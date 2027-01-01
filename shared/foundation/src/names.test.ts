import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMOJI, EMOJI_GROUPS, emojiOf, isEmoji, plainName, withEmoji } from './names.ts';

test('이름 맨 앞의 이모지만 바꾸고 뗀다', () => {
  for (const e of [...Object.values(EMOJI), ...EMOJI_GROUPS.flatMap((g) => g.emoji), '🇰🇷', '1️⃣']) { assert.ok(isEmoji(e), e); assert.equal(withEmoji(`${e} 여행`, '☕'), '☕ 여행'); assert.equal(withEmoji(`${e}여행`, ''), '여행'); }
  for (const x of ['', '가', '1', 'A', '™', '☕☕']) assert.equal(isEmoji(x), false, x);
  assert.deepEqual([emojiOf('2026 여행'), emojiOf('여행 ✈️'), withEmoji('여행', '✈️')], ['', '', '✈️ 여행']);
  assert.deepEqual(['결혼식 💍', '💍🎉결혼식', '우리 👨‍👩‍👧 가족', '🇰🇷', '카페™ 1호'].map(plainName), ['결혼식', '결혼식', '우리 가족', '', '카페™ 1호']);
  const all = EMOJI_GROUPS.flatMap((g) => g.emoji); assert.equal(new Set(all).size, all.length);
});
