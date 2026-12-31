import {uiText as t} from './ui-language.js';

const shape = {
  check:'<path d="m5 12 4.5 4.5L19 7"/>',
  light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  dark:'<path d="M20.9 13A9 9 0 0 1 11 3a9 9 0 1 0 9.9 10Z"/>',
};
const symbol = (key,cls='') => `<svg class="${cls}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shape[key]}</svg>`;
export function appearanceMarkup(){
  const prefs = window.gymAppearance.value;
  const group = (key,legend,opts) => `<fieldset class="look-${key}"><legend>${legend}</legend><div class="look-options">${opts.map(([value,name])=>`<button class="look-choice" type="button" data-choice="${key}" data-option="${value}" aria-pressed="${prefs[key]===value}">${key==='theme' ? `<i class="look-icon ${value}" aria-hidden="true"></i>` : key==='mode' ? symbol(value) : ''}<span>${name}</span>${key==='theme'?symbol('check','look-check'):''}</button>`).join('')}</div></fieldset>`;
  return `<section class="card appearance-panel" aria-labelledby="appearance-title">
    <div class="look-heading"><h2 id="appearance-title">${t('Оформление и язык','Appearance and language')}</h2><small role="status">${t('Только на этом устройстве','On this device only')}</small></div>
    <div class="look-grid">
      ${group('theme',t('Тема','Theme'),[['amber',t('Янтарь','Amber')],['titan',t('Титан','Titan')]])}
      ${group('mode',t('Режим','Mode'),[['light',t('Светлый','Light')],['dark',t('Темный','Dark')]])}
      ${group('language',t('Язык','Language'),[['ru','Русский'],['en','English']])}
    </div>
  </section>`;
}
export function wireAppearance(render) {
  document.querySelector('.appearance-panel')?.addEventListener('click', event => {
    const button = event.target.closest('button[data-choice]');
    if (!button) return;
    const {choice,option}=button.dataset;
    const prefs=window.gymAppearance.value;
    if(prefs[choice] === option) return;
    const saved=window.gymAppearance.apply({...prefs,[choice]:option},true);
    if(choice === 'language') {
      const fields=[...document.querySelectorAll('#settings-form [name]')];
      const scroll=window.scrollY;
      render();
      for(const field of fields){
        const element = document.getElementById('settings-form')?.elements.namedItem(field.name);
        if(!element) continue;
        if(field.type==='checkbox') element.checked=field.checked;
        else element.value=field.value;
      }
      document.querySelector(`[data-option="${option}"]`)?.focus({preventScroll:true});
      window.scrollTo({top:scroll,behavior:'instant'});
    } else {
      for (const element of document.querySelectorAll(`[data-choice="${choice}"]`)) {
        element.setAttribute('aria-pressed',String(option===element.dataset.option));
      }
    }
    if(!saved) document.querySelector('.look-heading small').textContent=t('Выбор действует до перезагрузки','Changes apply until reload');
  });
}

export function weekDial(week,count,noun){
  if(window.gymAppearance.value.theme!=='titan') return '';
  const days = week.filter(d=>d.sessions.length).length;
  return `<div class="titan-week"><div class="week-dial" aria-hidden="true"><svg viewBox="0 0 100 100">${week.map((d,i)=>`<circle class="${d.sessions.length?'lit':''}" cx="50" cy="50" r="43" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="27 245" transform="rotate(${i*360/7-83} 50 50)"/>`).join('')}</svg><strong>${days}<small>/7</small></strong></div><div class="week-legend"><strong>${count} ${noun}</strong><span>${t('Активные дни','Active days')} · ${days} ${t('из','of')} 7</span></div></div>`;
}
