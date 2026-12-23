import type { HudActions } from './hud.ts';
import type { DialogUI } from './dialog.ts';
import type { ChatUI } from './chat.ts';
import { escOpen } from './esc.ts';

const keys: Partial<Record<string, keyof Omit<HudActions, 'setTime'>>> = {
  m: 'mute', f: 'cycleEncounter', g: 'autoBattle', pageup: 'autoBattle', pagedown: 'autoBattle',
  n: 'noEnemy', t: 'autoCatch', b: 'heal', h: 'hd', o: 'action',
  j: 'map', k: 'travel', c: 'status', p: 'pets', i: 'items', q: 'quests', l: 'album',
};

export function gameKey(e: KeyboardEvent, a: HudActions, dialog: DialogUI, chat: ChatUI, fighting: boolean) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target instanceof HTMLElement ? e.target : null;
  const enter = e.key === 'Enter';
  const editing = t?.isContentEditable || t?.closest('input,textarea,select');
  if (editing && !(enter && t?.matches('#dialog input'))) return;
  const key = e.key.toLowerCase();
  const action = key === 'f' && e.shiftKey ? 'idle' : keys[key];
  if (!action && !enter && !(dialog.isOpen && e.key.startsWith('Arrow'))) return;
  if (t?.closest('dialog[open]') || [...document.querySelectorAll<HTMLElement>('[data-popup],[data-cancel]')].some(el => el.getClientRects().length)) return;
  let run: () => void;
  if (action === 'mute') run = a.mute;
  else if (dialog.isOpen) {
    const top = escOpen()[0];
    if (action || (top && top !== '对话')) return;
    run = () => dialog.key(e.key);
  } else if (enter) {
    if (t?.closest('button,a') || escOpen().length) return;
    run = () => chat.focus();
  } else {
    if (!action || (fighting && !['idle', 'cycleEncounter', 'autoBattle', 'autoCatch'].includes(action))) return;
    run = a[action];
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) run();
}
