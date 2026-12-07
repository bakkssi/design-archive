// 카테고리 정의와 자동 분류
//
// 사이트 이름, 설명, 주소에 들어 있는 키워드로 카테고리를 추천한다.
// 키워드는 검색할 때 동의어 역할도 한다. ("필터" 로 검색하면 '필터·이펙트' 카테고리 사이트가 나옴)
// 카테고리나 키워드를 바꾸고 싶으면 이 파일만 고치면 된다.

export const CATEGORIES = [
  { id: 'inspiration', label: '레퍼런스·영감', keywords: ['레퍼런스', '영감', '갤러리', '큐레이션', '아카이브', 'inspiration', 'inspire', 'reference', 'references', 'gallery', 'showcase', 'curated', 'curation', 'awards', 'moodboard', '무드보드'] },
  { id: 'font', label: '폰트·타이포', keywords: ['폰트', '서체', '글꼴', '타이포', '타이포그래피', '레터링', 'font', 'fonts', 'typeface', 'typefaces', 'typography', 'typographic', 'foundry', 'lettering', 'type foundry'] },
  { id: 'color', label: '컬러', keywords: ['컬러', '색상', '팔레트', '배색', '색조합', 'color', 'colors', 'colour', 'colours', 'palette', 'palettes', 'swatch', 'swatches'] },
  { id: 'gradient', label: '그라디언트', keywords: ['그라디언트', '그라데이션', '그래디언트', 'gradient', 'gradients', 'mesh gradient'] },
  { id: 'icon', label: '아이콘', keywords: ['아이콘', 'icon', 'icons', 'iconography', 'iconset', 'pictogram', '픽토그램'] },
  { id: 'illust', label: '일러스트', keywords: ['일러스트', '일러스트레이션', '삽화', 'illustration', 'illustrations', 'illustrator', 'vector art', 'drawings'] },
  { id: 'photo', label: '이미지·스톡', keywords: ['사진', '이미지', '스톡', '무료 이미지', 'photo', 'photos', 'photography', 'image', 'images', 'stock', 'free images'] },
  { id: 'mockup', label: '목업', keywords: ['목업', 'mockup', 'mockups', 'mock-up', 'device frame', 'devices'] },
  { id: 'filter', label: '필터·이펙트', keywords: ['필터', '이펙트', '효과', '텍스처', '텍스쳐', '노이즈', '질감', '그레인', '글리치', '프리셋', 'filter', 'filters', 'effect', 'effects', 'texture', 'textures', 'grain', 'grainy', 'noise', 'overlay', 'glitch', 'shader', 'shaders', 'lut', 'luts', 'preset', 'presets', 'halftone', 'dither'] },
  { id: '3d', label: '3D', keywords: ['3d', '쓰리디', '입체', '렌더', '렌더링', 'three', 'webgl', 'blender', 'render', 'rendering'] },
  { id: 'ui', label: 'UI·UX', keywords: ['ui', 'ux', 'ui kit', 'ui킷', '디자인 시스템', '디자인시스템', '컴포넌트', '패턴', '와이어프레임', '앱 디자인', 'design system', 'component', 'components', 'pattern', 'patterns', 'wireframe', 'interface', 'screens', 'app design'] },
  { id: 'motion', label: '모션', keywords: ['모션', '애니메이션', '인터랙션', 'motion', 'animation', 'animations', 'animated', 'lottie', 'interaction', 'interactions', 'transition', 'transitions'] },
  { id: 'tool', label: '툴·생성기', keywords: ['툴', '도구', '생성기', '변환', '편집기', '제너레이터', 'tool', 'tools', 'generator', 'generators', 'maker', 'editor', 'converter', 'builder', 'plugin', 'plugins'] },
  { id: 'logo', label: '로고·브랜딩', keywords: ['로고', '브랜딩', '브랜드', '아이덴티티', 'logo', 'logos', 'brand', 'branding', 'identity', 'brand identity'] },
  { id: 'learn', label: '아티클·학습', keywords: ['아티클', '블로그', '강의', '튜토리얼', '가이드', '매거진', '학습', 'article', 'articles', 'blog', 'tutorial', 'tutorials', 'guide', 'guides', 'course', 'courses', 'learn', 'magazine', 'newsletter'] },
  { id: 'portfolio', label: '포트폴리오', keywords: ['포트폴리오', '스튜디오', '에이전시', '디자이너', 'portfolio', 'portfolios', 'studio', 'agency', 'designer', 'freelance'] },
];

export const CAT_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// 잘 알려진 사이트는 키워드가 없어도 바로 분류 (siteKey 기준)
const KNOWN = {
  'awwwards.com': ['inspiration'],
  'godly.website': ['inspiration'],
  'land-book.com': ['inspiration'],
  'siteinspire.com': ['inspiration'],
  'httpster.net': ['inspiration'],
  'mobbin.com': ['ui', 'inspiration'],
  'pinterest.com': ['inspiration'],
  'behance.net': ['inspiration', 'portfolio'],
  'dribbble.com': ['inspiration'],
  'savee.com': ['inspiration'],
  'savee.it': ['inspiration'],
  'cosmos.so': ['inspiration'],
  'are.na': ['inspiration'],
  'fonts.google.com': ['font'],
  'fonts.adobe.com': ['font'],
  'noonnu.cc': ['font'],
  'fontshare.com': ['font'],
  'typewolf.com': ['font', 'learn'],
  'coolors.co': ['color', 'tool'],
  'color.adobe.com': ['color', 'tool'],
  'colorhunt.co': ['color'],
  'uigradients.com': ['gradient', 'color'],
  'phosphoricons.com': ['icon'],
  'lucide.dev': ['icon'],
  'flaticon.com': ['icon'],
  'iconoir.com': ['icon'],
  'unsplash.com': ['photo'],
  'pexels.com': ['photo'],
  'spline.design': ['3d', 'tool'],
  'lottiefiles.com': ['motion'],
  'figma.com': ['tool', 'ui'],
  'framer.com': ['tool'],
  'undraw.co': ['illust'],
  'blush.design': ['illust'],
  'ls.graphics': ['mockup'],
  'material.io': ['ui'],
  'fffuel.co': ['gradient', 'filter', 'tool'],
  'haikei.app': ['tool', 'gradient'],
};

const SPLIT_TOKENS = /[^a-z0-9가-힣]+/;

/** 비교용 텍스트 준비: 소문자 원문 + 토큰 집합 */
export function prepare(text) {
  const lower = String(text || '').toLowerCase();
  return { lower, tokens: new Set(lower.split(SPLIT_TOKENS).filter(Boolean)) };
}

/** 키워드 하나가 텍스트에 들어 있는지 (영어 짧은 단어는 단어 단위로만 비교해서 오탐을 줄임) */
export function hasKeyword(prep, kw) {
  if (/^[a-z0-9]+$/.test(kw)) {
    if (prep.tokens.has(kw)) return true;
    // 주소 안에 붙어 있는 긴 단어 (fontshare, grainy-gradients)
    return kw.length >= 4 && [...prep.tokens].some((t) => t.length > kw.length && t.includes(kw));
  }
  return prep.lower.includes(kw);
}

/**
 * 카테고리 추천
 * @param {{ title?: string, description?: string, url?: string, siteKey?: string }} site
 * @returns {string[]} 점수 순으로 최대 3개
 */
export function classify(site) {
  const scores = new Map();
  const add = (id, n) => scores.set(id, (scores.get(id) || 0) + n);
  const key = site.siteKey || '';
  for (const k of [key, key.split('/')[0]]) {
    if (KNOWN[k]) { KNOWN[k].forEach((id) => add(id, 5)); break; }
  }
  const prep = prepare([site.title, site.description, site.url].filter(Boolean).join(' '));
  for (const c of CATEGORIES) {
    for (const kw of c.keywords) if (hasKeyword(prep, kw)) add(c.id, 1);
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);
}
