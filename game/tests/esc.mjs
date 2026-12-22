import assert from 'node:assert/strict';
import test from 'node:test';
import { escInstall, escRegister, escOpen } from '../src/ui/esc.ts';

test('Esc 逐层关闭，忽略输入法和长按重复，重新登录不保留旧窗口', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  globalThis.window = new EventTarget();
  globalThis.Element = globalThis.HTMLElement = globalThis.HTMLInputElement = class {};
  globalThis.document = { querySelectorAll: () => [] };
  escInstall();
  const press = (opts = {}) => window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', ...opts }));
  const opened = new Set(['道具']);
  const entry = name => ({ name, isOpen: () => opened.has(name), esc: () => opened.delete(name) });
  escRegister(entry('相簿'), entry('道具'));
  window.dispatchEvent(new Event('pointerdown'));
  opened.add('相簿');
  press({ isComposing: true });
  assert.deepEqual(escOpen(), ['相簿', '道具']);
  press();
  press({ repeat: true });
  assert.deepEqual(escOpen(), ['道具']);
  escRegister(entry('相簿'));
  assert.deepEqual(escOpen(), []);
});
