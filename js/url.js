// URL 정규화와 중복 비교 키(siteKey) 만들기
//
// 기본 규칙: 도메인 단위로 비교한다. (blog.example.com == example.com/page == example.com)
// 예외 1) 플랫폼 도메인: aaa.github.io 와 bbb.github.io 는 서로 다른 사이트
// 예외 2) 여러 서비스를 하위 도메인으로 운영하는 회사: fonts.google.com 과 design.google.com 은 다른 사이트
// 예외 3) 경로가 곧 사이트인 플랫폼: behance.net/작가A 와 behance.net/작가B 는 다른 사이트

// 두 단계짜리 국가 도메인 (example.co.kr → 등록 도메인은 example.co.kr)
const MULTI_SUFFIX = new Set([
  'co.kr', 'or.kr', 'go.kr', 'ac.kr', 'ne.kr', 're.kr', 'pe.kr', 'ms.kr', 'hs.kr', 'es.kr', 'sc.kr',
  'co.uk', 'org.uk', 'ac.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.jp', 'ne.jp', 'or.jp',
  'com.br', 'com.cn', 'com.tw', 'com.hk', 'com.sg', 'co.nz', 'co.in', 'com.mx', 'com.tr', 'co.za',
]);

// 하위 도메인마다 주인이 다른 플랫폼 (Public Suffix List 일부 + 국내 서비스)
export const PLATFORM_SUFFIX = [
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'onrender.com',
  'fly.dev', 'herokuapp.com', 'glitch.me', 'web.app', 'firebaseapp.com', 'replit.app', 'surge.sh',
  'notion.site', 'framer.website', 'framer.app', 'framer.ai', 'framer.media', 'webflow.io',
  'wixsite.com', 'carrd.co', 'cargo.site', 'squarespace.com', 'tumblr.com', 'blogspot.com',
  'wordpress.com', 'substack.com', 'medium.com', 'ghost.io', 'myportfolio.com', 'super.site',
  'readymag.website', 'softr.app', 'bubbleapps.io', 'neocities.org', 'itch.io', 'studio.site',
  'figma.site', 'lovable.app', 'tistory.com', 'oopy.io', 'imweb.me', 'creatorlink.net',
];

// 하위 도메인을 서로 다른 사이트로 보는 회사 도메인 (설정에서 더 추가할 수 있음)
export const BUILTIN_SPLIT = [
  'google.com', 'adobe.com', 'apple.com', 'microsoft.com', 'amazon.com', 'ibm.com', 'atlassian.com',
  'shopify.com', 'salesforce.com', 'mozilla.org', 'naver.com', 'daum.net', 'kakao.com', 'kakaocorp.com',
  'samsung.com', 'envato.com', 'line.me', 'yahoo.com', 'meta.com',
];

// 경로까지 봐야 하는 플랫폼: n = 앞에서부터 몇 개의 경로를 비교할지
// deep = 첫 경로가 특정 값일 때 더 깊이 비교 (behance.net/gallery/123 처럼 작품 단위 주소)
const PATH_RULES = {
  'behance.net': { n: 1, deep: { gallery: 2 } },
  'dribbble.com': { n: 1, deep: { shots: 2 } },
  'pinterest.com': { n: 1, deep: { pin: 2 } },
  'instagram.com': { n: 1, deep: { p: 2, reel: 2 } },
  'x.com': { n: 1 },
  'threads.net': { n: 1 },
  'threads.com': { n: 1 },
  'youtube.com': { n: 1 },
  'vimeo.com': { n: 1 },
  'tiktok.com': { n: 1 },
  'facebook.com': { n: 1 },
  'linkedin.com': { n: 2 },
  'github.com': { n: 2 },
  'codepen.io': { n: 1 },
  'figma.com': { n: 1, deep: { community: 3, file: 2, design: 2, proto: 2 } },
  'notion.so': { n: 1 },
  'medium.com': { n: 1 },
  'blog.naver.com': { n: 1 },
  'velog.io': { n: 1 },
  'brunch.co.kr': { n: 1 },
  'linktr.ee': { n: 1 },
  'are.na': { n: 2 },
  'cosmos.so': { n: 1 },
  'artstation.com': { n: 1, deep: { artwork: 2 } },
  'sites.google.com': { n: 2 },
  'docs.google.com': { n: 3 },
  'wixsite.com': { n: 1 },
};

// 같은 서비스의 다른 주소
const ALIASES = {
  'twitter.com': 'x.com',
  'pinterest.co.kr': 'pinterest.com',
  'instagr.am': 'instagram.com',
};

// 단축 URL: 원래 주소를 알 수 없어서 중복 검사가 정확하지 않음
const SHORTENERS = new Set([
  'bit.ly', 't.co', 'goo.gl', 'tinyurl.com', 'ow.ly', 'buff.ly', 'is.gd', 'han.gl', 'me2.kr',
  'url.kr', 'buly.kr', 'vo.la', 'naver.me', 'a.co', 'rebrand.ly', 'cutt.ly', 'shorturl.at',
]);

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|igshid|si|ref|ref_src|mc_cid|mc_eid|_ga|_gl)$/i;

/** 사용자가 적은 도메인 문자열을 비교 가능한 형태로 ("https://www.Adobe.com/" → "adobe.com") */
export function normDomain(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^(www\d*|m|mobile)\./, '');
}

function stripPrefix(host) {
  // www., www2., m., mobile. 은 같은 사이트로 본다 (최소 한 단계 도메인은 남김)
  return host.replace(/^(www\d*|m|mobile)\.(?=[^.]+\.[^.]+)/, '');
}

function isIp(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[');
}

/** 등록 도메인 (fonts.google.com → google.com, aaa.github.io → aaa.github.io) */
export function registrable(host) {
  if (isIp(host) || host === 'localhost') return host;
  for (const suf of PLATFORM_SUFFIX) {
    if (host === suf) return host;
    if (host.endsWith('.' + suf)) {
      const rest = host.slice(0, -suf.length - 1).split('.');
      return rest[rest.length - 1] + '.' + suf;
    }
  }
  const labels = host.split('.');
  if (labels.length >= 3 && MULTI_SUFFIX.has(labels.slice(-2).join('.'))) return labels.slice(-3).join('.');
  return labels.slice(-2).join('.');
}

function pathRuleFor(base) {
  if (PATH_RULES[base]) return PATH_RULES[base];
  const parent = base.split('.').slice(1).join('.');
  return PATH_RULES[parent] || null;
}

function segments(pathname) {
  return pathname.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); }
  });
}

/** 중복 비교 키 */
export function makeKey(host, pathname, extraSplit = []) {
  const reg = ALIASES[registrable(host)] || registrable(host);
  const split = new Set([...BUILTIN_SPLIT, ...extraSplit.map(normDomain).filter(Boolean)]);
  const base = split.has(reg) || split.has(host) ? host : reg;
  const rule = pathRuleFor(base);
  if (!rule) return base;
  const segs = segments(pathname);
  if (!segs.length) return base;
  const n = (rule.deep && rule.deep[segs[0]]) || rule.n;
  return base + '/' + segs.slice(0, n).join('/');
}

/**
 * 입력한 URL을 해석한다. 잘못된 주소면 null.
 * @returns {{ href: string, host: string, siteKey: string, shortener: boolean } | null}
 */
export function parseUrl(input, extraSplit = []) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const hostname = u.hostname.replace(/\.$/, '');
  if (!hostname || (!hostname.includes('.') && hostname !== 'localhost')) return null;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = '';
  const host = stripPrefix(hostname);
  return {
    href: u.href,
    host,
    siteKey: makeKey(host, u.pathname, extraSplit),
    shortener: SHORTENERS.has(host),
  };
}

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const words = (s) => s.split(/[-_]+/).filter(Boolean).map(cap).join(' ');

/** 사이트 이름 추측 (coolors.co → Coolors, fonts.google.com → Google Fonts) */
export function guessTitle(host) {
  if (!host) return '';
  const reg = registrable(host);
  const regName = reg.split('.')[0];
  if (regName.startsWith('xn--')) return ''; // 한글 도메인은 이름을 직접 입력
  if (PLATFORM_SUFFIX.some((suf) => reg.endsWith('.' + suf))) return words(regName);
  if (host !== reg && BUILTIN_SPLIT.includes(reg)) {
    const sub = host.slice(0, -reg.length - 1).split('.').pop();
    return `${words(regName)} ${words(sub)}`;
  }
  return words(regName);
}
