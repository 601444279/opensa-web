import test from 'node:test';
import assert from 'node:assert/strict';
import { gameKey } from '../src/ui/game_keys.ts';

globalThis.HTMLElement = class {
  constructor(editing) { this.editing = editing; }
  closest(sel) { return this.editing && sel.includes('input'); }
};
globalThis.document = { querySelectorAll: () => [] };
const calls = [];
const actions = new Proxy({}, { get: (_, key) => () => calls.push(key) });
const dialog = { isOpen: false, key: k => calls.push(k) };
const chat = { focus: () => calls.push('chat') };
const press = (key, props = {}, fighting = false) => gameKey({
  key, target: new HTMLElement(false), preventDefault() {}, stopImmediatePropagation() {}, ...props,
}, actions, dialog, chat, fighting);

test('游戏快捷键沿用按钮，打字、组合键、长按不触发', () => {
  for (const k of ['M','f','g','PageUp','PageDown','N','t','b','c','p','i','q','j','k','l','o','h','Enter']) press(k);
  assert.deepEqual(calls.splice(0), ['mute','cycleEncounter','autoBattle','autoBattle','autoBattle','noEnemy','autoCatch','heal','status','pets','items','quests','map','travel','album','action','hd','chat']);
  press('F', { shiftKey: true });
  press('f', { repeat: true });
  press('f', { target: new HTMLElement(true) });
  assert.deepEqual(calls.splice(0), ['idle']);
  for (const props of [{ repeat:true },{ ctrlKey:true },{ altKey:true },{ metaKey:true },
    { isComposing:true },{ keyCode:229 },{ target:new HTMLElement(true) }]) press('m', props);
  for (const k of ['m','F','G','j','b']) press(k, {}, true);
  assert.deepEqual(calls.splice(0), ['mute','cycleEncounter','autoBattle']);
});

test('对话优先于聊天和走路，静音仍可切换', () => {
  dialog.isOpen = true;
  for (const k of ['f','g','ArrowDown','Enter','m']) press(k);
  assert.deepEqual(calls.splice(0), ['ArrowDown','Enter','mute']);
});
