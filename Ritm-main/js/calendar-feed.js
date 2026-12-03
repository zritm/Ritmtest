// Управление личной iCalendar-трансляцией Ritm.
import { h, clear } from './util.js';
import { openSheet, actionSheet, group, groupTitle, groupNote, row, toast, ic } from './ui.js';
import * as Sync from './sync.js';

function localTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
  catch (_) { return 'UTC'; }
}

async function copyText(value) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (_) { /* пробуем совместимый вариант ниже */ }
  const input = h('textarea', {
    value,
    readonly: true,
    'aria-hidden': 'true',
    style: { position: 'fixed', opacity: '0', pointerEvents: 'none', left: '-9999px', top: '0' },
  });
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  input.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
  input.remove();
  return copied;
}

export function openCalendarFeedManager() {
  const state = { loading: true, busy: false, active: false, feedUrl: '', timeZone: '', error: '' };
  let api;

  const draw = () => {
    if (!api?.body) return;
    clear(api.body);

    const content = [];
    content.push(groupTitle('Личная трансляция'));
    content.push(group(
      row('Состояние', state.loading
        ? h('span', { class: 'dim' }, 'Проверяем…')
        : state.active
          ? h('span', { class: 'ok-text' }, 'Включена')
          : h('span', { class: 'dim' }, 'Выключена'), { icon: 'calendar', iconColor: 'blue' }),
      state.active ? h('div', { class: 'row solo' },
        h('input', {
          class: 'inp',
          type: 'url',
          value: state.feedUrl,
          readonly: true,
          spellcheck: false,
          'aria-label': 'Ссылка на календарь Ritm',
          onfocus: (event) => event.target.select(),
          onclick: (event) => event.target.select(),
        })) : null,
      state.active ? h('button', {
        type: 'button',
        class: 'row-btn',
        disabled: state.busy,
        onclick: async () => {
          const copied = await copyText(state.feedUrl);
          toast(copied ? 'Ссылка скопирована' : 'Не удалось скопировать ссылку');
        },
      }, ic('copy', 17), ' Скопировать ссылку') : null,
      state.active && typeof navigator.share === 'function' ? h('button', {
        type: 'button',
        class: 'row-btn',
        disabled: state.busy,
        onclick: async () => {
          try { await navigator.share({ title: 'Мой календарь Ritm', text: 'Подпишись на мой календарь Ritm', url: state.feedUrl }); }
          catch (error) { if (error?.name !== 'AbortError') toast('Не удалось открыть меню отправки'); }
        },
      }, ic('share', 17), ' Поделиться ссылкой') : null,
    ));

    if (state.error) content.push(groupNote(state.error));
    if (state.active) {
      content.push(groupNote('Эта ссылка открывает только твои события и незавершённые задачи с датой. Любой, у кого есть ссылка, сможет просматривать их. Импортированные календари, шаблоны, привычки и завершённые задачи не передаются.'));
      content.push(groupTitle('Подключение'));
      content.push(group(
        row('Apple Calendar', h('span', { class: 'dim small' }, 'Добавить календарь по подписке')),
        row('Google Calendar', h('span', { class: 'dim small' }, 'Добавить календарь по URL')),
      ));
      content.push(groupNote('Добавь эту ссылку как календарь по подписке. Ritm будет отдавать актуальные данные, а Apple и Google будут получать обновления со своей периодичностью. Изменить данные через эту ссылку нельзя.'));
      content.push(groupTitle('Управление ссылкой'));
      content.push(group(
        h('button', {
          type: 'button',
          class: 'row-btn',
          disabled: state.busy,
          onclick: () => actionSheet({
            title: 'Перевыпустить ссылку?',
            message: 'Старая ссылка перестанет отдавать новые данные. В Google Calendar, Apple Calendar и у всех, кому ты её отправлял, потребуется заменить ссылку. Уже загруженные события могут оставаться в стороннем приложении до обновления или удаления подписки.',
            actions: [{ label: 'Перевыпустить', danger: true, onClick: rotate }],
          }),
        }, 'Перевыпустить ссылку'),
        h('button', {
          type: 'button',
          class: 'row-btn danger',
          disabled: state.busy,
          onclick: () => actionSheet({
            title: 'Отключить трансляцию?',
            message: 'Ссылка перестанет отдавать новые данные. Уже загруженные события могут оставаться в Google Calendar или Apple Calendar до обновления или удаления подписки.',
            actions: [{ label: 'Отключить', danger: true, onClick: revoke }],
          }),
        }, 'Отключить ссылку'),
      ));
    } else if (!state.loading) {
      content.push(groupNote('Создаётся одна секретная ссылка для твоего аккаунта. Она будет содержать только личные события и незавершённые задачи с датой. Её можно добавить в Google Calendar и Apple Calendar или отправить другому человеку.'));
      content.push(h('button', {
        type: 'button',
        class: 'btn-primary',
        disabled: state.busy,
        onclick: create,
      }, state.busy ? 'Создаём ссылку…' : 'Создать ссылку'));
    }

    if (state.busy && state.active) content.push(groupNote('Сохраняем изменения…'));
    content.push(h('div', { class: 'sheet-pad' }));
    api.body.append(...content);
  };

  const load = async () => {
    state.loading = true;
    state.error = '';
    draw();
    try {
      const result = await Sync.invokeFunction('calendar-feed', { action: 'status' });
      state.active = !!result.active;
      state.feedUrl = result.feedUrl || '';
      state.timeZone = result.timeZone || '';
    } catch (error) {
      state.error = error.message || 'Не удалось проверить трансляцию календаря.';
    } finally {
      state.loading = false;
      draw();
    }
  };

  async function create() {
    state.busy = true;
    state.error = '';
    draw();
    try {
      const synced = await Sync.syncNow(true);
      if (!synced || Sync.status().pending > 0) throw new Error('Сначала дождись синхронизации последних изменений Ritm.');
      const result = await Sync.invokeFunction('calendar-feed', { action: 'create', timeZone: localTimeZone() });
      state.active = !!result.active;
      state.feedUrl = result.feedUrl || '';
      state.timeZone = result.timeZone || localTimeZone();
      toast('Личная ссылка создана');
    } catch (error) {
      state.error = error.message || 'Не удалось создать ссылку.';
    } finally {
      state.busy = false;
      draw();
    }
  }

  async function rotate() {
    state.busy = true;
    state.error = '';
    draw();
    try {
      const result = await Sync.invokeFunction('calendar-feed', { action: 'create', timeZone: localTimeZone() });
      state.active = !!result.active;
      state.feedUrl = result.feedUrl || '';
      state.timeZone = result.timeZone || localTimeZone();
      toast('Старая ссылка отключена, новая создана');
    } catch (error) {
      state.error = error.message || 'Не удалось перевыпустить ссылку.';
    } finally {
      state.busy = false;
      draw();
    }
  }

  async function revoke() {
    state.busy = true;
    state.error = '';
    draw();
    try {
      await Sync.invokeFunction('calendar-feed', { action: 'revoke' });
      state.active = false;
      state.feedUrl = '';
      state.timeZone = '';
      toast('Трансляция отключена');
    } catch (error) {
      state.error = error.message || 'Не удалось отключить трансляцию.';
    } finally {
      state.busy = false;
      draw();
    }
  }

  api = openSheet({
    title: 'Трансляция календаря',
    left: { label: 'Назад' },
    right: { label: 'Готово', bold: true },
    tall: true,
    build(sheet) {
      api = sheet;
      draw();
      void load();
    },
  });
  return api;
}
