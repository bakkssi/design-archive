// 검색: 단어 검색 + 카테고리 의미 검색
//
// "필터 사이트" → '사이트'는 버리고 '필터'만 남김 → '필터·이펙트' 카테고리 사이트 + '필터'가 들어간 사이트
// 단어가 여러 개면 모두 만족하는 사이트만 보여준다.

import { CATEGORIES } from './classify.js';

const STOPWORDS = new Set([
  '사이트', '사이트들', '웹사이트', '홈페이지', '페이지', '관련', '관련된', '추천', '모음', '모음집', '찾기', '찾아줘',
  '좋은', '무료', '것', '곳', '들', '좀', 'site', 'sites', 'website', 'websites', 'web', 'page', 'the', 'for', 'and',
]);
const PARTICLES = ['에서', '으로', '이랑', '하고', '을', '를', '은', '는', '이', '가', '의', '로', '랑', '과', '와'];

function cleanToken(t) {
  let s = t.replace(/(사이트|사이트들|웹사이트)$/, '');
  if (/[가-힣]$/.test(s) && s.length >= 3) {
    for (const p of PARTICLES) {
      if (s.endsWith(p) && s.length - p.length >= 2) { s = s.slice(0, -p.length); break; }
    }
  }
  return s;
}

export function tokenize(q) {
  return String(q || '').toLowerCase().split(/[\s,]+/)
    .map(cleanToken)
    .filter((t) => t && !STOPWORDS.has(t));
}

/** 검색어 하나가 가리키는 카테고리들 */
export function categoriesFor(token) {
  return CATEGORIES.filter((c) => {
    const label = c.label.toLowerCase();
    if (label.split('·').some((part) => part === token || (token.length >= 2 && part.startsWith(token)))) return true;
    return c.keywords.some((k) => k === token || (token.length >= 3 && k.startsWith(token)));
  }).map((c) => c.id);
}

/**
 * @param {object[]} sites
 * @param {string} q
 * @param {(site: object) => string} extraText 폴더 경로 등 추가로 검색할 텍스트
 * @returns {{ results: object[], tokens: string[], hints: string[] }}
 */
export function search(sites, q, extraText = () => '') {
  const tokens = tokenize(q);
  if (!tokens.length) return { results: [], tokens, hints: [] };
  const tokenCats = tokens.map(categoriesFor);
  const hints = [...new Set(tokenCats.flat())];

  const scored = [];
  for (const s of sites) {
    const title = (s.title || '').toLowerCase();
    const tags = (s.tags || []).join(' ').toLowerCase();
    const rest = [s.url, s.description, s.memo, extraText(s)].join(' ').toLowerCase();
    let score = 0;
    let ok = true;
    tokens.forEach((t, i) => {
      let hit = 0;
      if (title.includes(t)) hit += 3;
      if (tags.includes(t)) hit += 2;
      if ((s.categories || []).some((c) => tokenCats[i].includes(c))) hit += 3;
      if (rest.includes(t)) hit += 1;
      if (!hit) ok = false;
      score += hit;
    });
    if (ok) scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score || (a.s.title || '').localeCompare(b.s.title || '', 'ko'));
  return { results: scored.map((x) => x.s), tokens, hints };
}
