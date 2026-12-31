
(() => {
  const key = 'gym.appearance.v1';
  const base = new URL('./', document.currentScript?.src || location.origin + "/");
  const icon = document.querySelector('link[rel="icon"]');
  const touch = document.querySelector('link[rel="apple-touch-icon"]');
  const manifest = document.querySelector('link[rel="manifest"]');
  const defaults = ['icons/icon.svg', 'icons/apple-touch-icon.png', 'manifest.webmanifest'].map(path=>new URL(path,base).href);
  let current;
  function apply(input, save = false) {
    const theme = input?.theme === 'titan' ? 'titan' : 'amber';
    const mode = input?.mode === 'light' ? 'light' : 'dark';
    const language = input?.language === 'en' ? 'en' : 'ru';
    const blue = theme === 'titan';
    const light = mode === 'light';
    const root = document.documentElement;
    root.lang = language;
    root.dataset.theme = theme;
    root.dataset.mode = mode;
    const color = light ? blue ? '#f1f4f9' : '#f8f6f1' : blue ? '#0c1423' : '#111214';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',color);
    document.querySelector('meta[name=color-scheme]')?.setAttribute('content',mode);
    if (icon) {
      icon.type = blue ? 'image/png' : 'image/svg+xml';
      icon.href = blue ? new URL('icons/titan-32.png',base).href : defaults[0];
    }
    if (touch) touch.href = blue ? new URL('icons/titan-180.png',base).href : defaults[1];
    if (manifest) manifest.href = !blue && !light && language === 'ru' ? defaults[2] :
      new URL(`icons/${theme}-${mode}-${language}.webmanifest`,base).href;
    current = Object.freeze({theme, mode, language});
    if (save) {
      try { localStorage.setItem(key,JSON.stringify(current)); } catch { return false; }
    }
    return true;
  }
  let previous;
  try { previous = JSON.parse(localStorage.getItem(key)); } catch {}
  apply(previous);
  window.gymAppearance = {apply, get value(){return current}};
})();

