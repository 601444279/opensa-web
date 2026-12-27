import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = { port: '5280' };
globalThis.window = {};
const { DialogUI } = await import('../src/ui/dialog.ts');
const { WIN, BTN } = await import('../src/net/session.ts');

test('强者榜确定不再请求第一页，翻页、指定名次和其他窗口不变', () => {
  for (const [seqno,button,data,expected] of [[251,BTN.OK,'0',BTN.CANCEL],[251,BTN.NEXT,'0',BTN.NEXT],
    [251,BTN.PREV,'0',BTN.PREV],[251,BTN.OK,'24',BTN.OK],[252,BTN.OK,'0',BTN.OK]]) {
    const d = Object.create(DialogUI.prototype);
    d.current = {seqno,type:WIN.WIDEMESSAGE};
    d.close = () => d.current = null;
    let sent;
    d.onReply = (_,b,t) => sent = [b,t];
    d.reply(button,data);
    assert.equal(d.current,null);
    assert.deepEqual(sent,[expected,data]);
  }
});
