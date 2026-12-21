// SOT、JOT、EOT 反复跑，不能用一次领奖记录挡住后续路线。
export const circuits = new Map([['sot', 1], ['ljot', 2], ['lfeot', 4]]);
export function onceOnly(q: { id: string; title: string }) {
  return !circuits.has(q.id) && (q.id === 'gjba' || q.id === 'lsdia' || q.id === 'lsgai' || q.id === 'rion' || q.id === 'ljpil' || q.id === 'lj165' || q.title.includes('能反复做'));
}

// 只记任务面板的首轮记录，服务端的道具、标记、奖励均不改。
export class QuestHistory {
  private key = '';
  private records = new Map<string, string>();

  forPlayer(name: string) {
    const key = name && 'sa.quest.once.' + name;
    if (key !== this.key) {
      this.key = key;
      this.records.clear();
      try {
        if (key) this.records = new Map(JSON.parse(localStorage.getItem(key) || '[]'));
      } catch { /* 没有可读记录时从当前任务状态开始 */ }
    }
    return this;
  }

  get(id: string) { return this.records.get(id); }

  set(id: string, reward?: string) {
    if (!this.key || circuits.has(id) || this.get(id) === reward) return;
    if (reward === undefined) this.records.delete(id);
    else this.records.set(id, reward);
    try { localStorage.setItem(this.key, JSON.stringify([...this.records])); } catch { /* 无痕模式只记本次登录 */ }
  }
}
