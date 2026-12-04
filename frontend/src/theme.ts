// 디자인 시안 전환: a = 1안(흰 배경·빨강 강조), b = 2안(검정 히어로·노랑 강조, Manus 원안)
// 주소에 ?theme=a 또는 ?theme=b 를 붙이면 그 시안으로 열리고, 고른 시안은 이 브라우저에 기억된다.
export type Theme = 'a' | 'b';
const KEY = 'ui-theme';

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'b' ? 'b' : 'a';
}

export function setTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch { /* 저장 못 해도 화면은 바뀐다 */ }
}

export function initTheme(): void {
  const q = new URLSearchParams(window.location.search).get('theme');
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { saved = null; }
  const t = q === 'a' || q === 'b' ? q : saved === 'b' ? 'b' : 'a';
  setTheme(t);
}
