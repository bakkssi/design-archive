// 브라우저 북마크 HTML(크롬, 엣지, 웨일, 파이어폭스 내보내기 파일) 읽기

// 브라우저가 기본으로 만드는 최상위 폴더는 폴더로 만들지 않는다
const ROOT_NAMES = /^(bookmarks bar|bookmarks toolbar|bookmarks menu|other bookmarks|mobile bookmarks|favorites bar|bookmarks|북마크바|북마크 바|북마크 메뉴|기타 북마크|모바일 북마크|즐겨찾기 모음|즐겨찾기 표시줄|즐겨찾기)$/i;

/**
 * @param {string} html
 * @returns {{ url: string, title: string, path: string[] }[]}
 */
export function parseBookmarks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  const done = new WeakSet();

  function walk(container, path) {
    for (const el of container.children) {
      const tag = el.tagName;
      if (tag === 'A') {
        const url = el.getAttribute('href') || '';
        if (/^https?:/i.test(url)) out.push({ url, title: el.textContent.trim(), path });
      } else if (tag === 'H3') {
        let list = el.nextElementSibling;
        while (list && list.tagName !== 'DL') list = list.nextElementSibling;
        if (!list) continue;
        const name = el.textContent.trim();
        const isRoot = path.length === 0 && (el.hasAttribute('personal_toolbar_folder') || ROOT_NAMES.test(name));
        done.add(list);
        walk(list, isRoot || !name ? path : [...path, name]);
      } else if (!done.has(el)) {
        walk(el, path);
      }
    }
  }

  walk(doc.body, []);
  return out;
}
