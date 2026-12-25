import { loadBook, rule, triggered, type Action } from './tactics_book.ts';
import type { Magic, ProSkill, StatusStore } from '../net/status.ts';
import { battleKind, pickProfessionSkill, tryMirror, sweepTarget, ailments, CURES, cureMatches, F, healAmount, isHealMagic, isMirrorMagic, isReviveMagic, isWhole, petAidClaims, type SupUnit } from './battle_support.ts';
import { bloodCommand, mpItem, practiceTarget, recoverMp } from './profession_training.ts';
import { autoSkills, trainingFor } from './training_store.ts';
import { trialMeat } from './meat_keep.ts';

const statusMagic = (m: Magic) => /状态/.test(m.memo) && /回复|解除/.test(m.memo) && !isReviveMagic(m) && !isHealMagic(m);
const X = (n: number) => n.toString(16).toUpperCase();
type Fighter = SupUnit & { name?: string; ride?: number; petHp?: number };
type Status = Pick<StatusStore, 'items' | 'magics' | 'proSkills' | 'player' | 'prof'>;

// 定向战术可使用有特殊前提的技能，不把它们加入野战随机练习。
function tacticTarget(k: ProSkill) {
  if (!k.use || (k.mp <= 0 && k.id !== 11)) return null;
  switch (k.id) {
    case 11: return 'mp';
    case 21: return 'self';
    case 38: return 'shield';
    case 40: return 'dying';
    case 49: return 'corpse';
    case 52: case 62: return 'disrupt';
    case 54: return 'mount';
    case 56: return 'capture';
    case 57: return 'allyPet';
    // 55 加工、58 自给自足在现服误绑连环攻击、激化攻击。
    default: return practiceTarget(k);
  }
}

export function sources(s: Status, a: Action) {
  const names = new Map<string, string>();
  if (a === 'skill' || a === 'protect' || a === 'mp') {
    for (const k of s.proSkills ?? []) {
      if (!k) continue;
      const kind = tacticTarget(k);
      if (!kind) continue;
      const action = kind === 'mp' ? 'mp' : ['self','allies','allyPet','capture'].includes(kind) ? 'protect' : 'skill';
      if (a === action) names.set('P'+k.id, k.name);
    }
    if (a !== 'mp') return names;
  }
  for (const m of s.magics ?? []) {
    if (!m || m.field === 2) continue;
    const ok = a === 'mirror' ? isMirrorMagic(m) : a === 'revive' ? isReviveMagic(m) : a === 'cure' ? statusMagic(m)
      : a === 'ailment' ? [1,8].includes(m.target) && !!ailments[m.name.split('的精灵')[0]]
      : a === 'magic' ? !isReviveMagic(m) && [9,10,11].includes(m.target)
      : (a === 'heal' || a === 'group') && isHealMagic(m) && !isReviveMagic(m) && (a === 'group') === isWhole(m.target);
    if (ok) names.set('J'+m.name, m.name);
  }
  for (const i of s.items ?? []) {
    if (!i || i.slot < 9 || i.field === 2 || trialMeat(i.name)) continue;
    if (a === 'revive' ? /气绝/.test(i.memo) : a === 'mp' ? mpItem(i) :
      a === 'heal' && /耐久力/.test(i.memo) && /回复/.test(i.memo) && !/气绝/.test(i.memo)) names.set('I'+i.name, i.name);
  }
  return names;
}

export function tacticCommand(s: Status, no: number, field: Iterable<Fighter>, mp: number, catching: boolean, capture?: { trained: boolean }) {
  if (!s.player?.name || no < 0 || no >= 20) return;
  const book = loadBook();
  const units = [...field], lo = no < 10 ? 0 : 10, side = lo ? 21 : 20;
  const ours = units.filter(u => u.no >= lo && u.no < lo+10 && u.maxHp > 0);
  const alive = (u: Fighter) => u.hp > 0 && !(u.flags & F.DEAD);
  const me = ours.find(u => u.no === no);
  if (!me || !alive(me)) return;
  const claim = petAidClaims(ours);
  const enemies = units.filter(u => u.no < 20 && (u.no < 10) !== (no < 10) && alive(u));
  const living = ours.filter(alive);
  // 规则都跳过时直接普攻，不能把没抽中的技能交回旧 AI 再抽。
  const plan = battleKind.wild ? trainingFor(s) : null;
  const automatic = plan ? autoSkills(s, plan) : s.proSkills;
  const rows = book.people[battleKind.plan];
  for (const r of [...rows, rule('attack',100,'weak')]) {
    const a = r.action;
    if (a === 'mirror' ? !r.enabled || !r.chance : !triggered(r)) continue;
    if (a === 'auto') return;
    if (catching && a === 'mirror') continue;
    if (a === 'guard') {
      if (!catching && (r.percent === 100 || me.hp < me.maxHp*r.percent/100)) return 'G';
      continue;
    }
    const valid = sources(s, a);
    const allow = (id: string) => valid.has(id) && (!r.source || r.source === id);
    if (a === 'protect' && r.source === 'P56') {
      if (!catching || !capture || capture.trained) continue;
      const k = s.proSkills.find(k => k && k.id === 56 && allow('P56') && k.mp <= mp);
      if (!k) continue;
      capture.trained = true;
      return 'P|'+X(k.slot)+'|'+X(no);
    }
    const spells = (s.magics ?? []).filter((m): m is Magic => !!m && m.field !== 2 && m.mp <= mp && allow('J'+m.name));
    if (a === 'attack' || a === 'skill' || a === 'magic' || a === 'ailment') {
      if (catching || enemies.length < r.count) continue;
      const foe = enemies.sort((u,v) => (r.target === 'strong' ? -1 : 1)*(u.hp-v.hp))[0];
      if (!foe) continue;
      if (a === 'attack') {
        const target = r.target === 'weak' ? sweepTarget(no,units,s.player.atk ?? 0,foe.no) ?? foe.no : foe.no;
        return target < 0 ? 'G' : 'H|'+X(target);
      }
      if (plan && a === 'skill' && !r.source) {
        if (plan.enabled) {
          const cmd = pickProfessionSkill(no, units, enemies, automatic, mp, plan.ids);
          if (cmd) return cmd;
          continue;
        }
        if (enemies.every(u => u.hp <= (s.player.atk ?? 0) * .75)) continue;
      }
      const row = foe.no < 5 ? 25 : foe.no < 10 ? 26 : foe.no < 15 ? 23 : 24;
      if (a === 'ailment') {
        for (const m of spells) {
          const flag = ailments[m.name.split('的精灵')[0]];
          const hit = enemies.find(u => !(u.flags & flag));
          if (hit) return 'J|'+X(m.slot)+'|'+X(m.target === 8 ? 41-side : hit.no);
        }
      } else if (a === 'magic') {
        const m = spells[0];
        if (m) return 'J|'+X(m.slot)+'|'+X(m.target === 11 ? 41-side : m.target === 10 ? row : foe.no);
      } else {
        for (const k of (r.source ? s.proSkills : automatic) ?? []) {
          if (!k || k.mp > mp || !allow('P'+k.id)) continue;
          const kind = tacticTarget(k);
          if (!kind) continue;
          if (kind === 'shield' && s.items[6]?.type !== 25) continue;
          if (kind === 'dying' && me.hp > 10) continue;
          if (kind === 'corpse') {
            if (!r.source) continue;
            const dead = units.find(u => u.no >= 0 && u.no < 20 && (u.no < 10) !== (no < 10) && u.maxHp > 0 && !(u.flags & (1 << 2)) && !alive(u));
            if (dead) return 'P|'+X(k.slot)+'|'+X(dead.no);
            continue;
          }
          if (kind === 'mount') {
            const rider = enemies.find(u => (u.ride ?? 0) > 0 && (u.petHp ?? 0) > 0);
            if (rider) return 'P|'+X(k.slot)+'|'+X(rider.no);
            continue;
          }
          if (kind === 'disrupt') {
            const flag = k.id === 52 ? 1 << 24 : 1 << 20;
            const hit = enemies.find(u => !(u.flags & flag) && !claim(u.no).controlled &&
              (k.id !== 52 || !(u.flags & (1 << 2))));
            if (!hit) continue;
            claim(hit.no).controlled = true;
            return 'P|'+X(k.slot)+'|'+X(hit.no);
          }
          if (kind === 'control') {
            const free = enemies.find(u => !(u.flags & (F.SLEEP | F.STONE | F.PARALYSIS | (1<<17) | (1<<18))) && !claim(u.no).controlled);
            if (!free) continue;
            claim(free.no).controlled = true;
            return 'P|'+X(k.slot)+'|'+X(free.no);
          }
          const to = kind === 'enemies' ? 41-side : kind === 'row' ? row : foe.no;
          return 'P|'+X(k.slot)+'|'+X(to);
        }
      }
      continue;
    }
    if (a === 'mp' && !(mp < (s.player.maxMp ?? 0)*r.percent/100)) continue;
    if (a === 'mp' && (!r.source || r.source === 'P11')) {
      const cmd = r.source ? bloodCommand(s.proSkills, me, mp, catching, true)
        : recoverMp(automatic, s.items, me, mp, catching);
      if (cmd) return cmd;
      continue;
    }
    const targets = ours.filter(u => {
      if (a === 'mp') return u.no === no;
      if (r.target === 'people' && u.no >= lo+5 || r.target === 'pets' && u.no < lo+5 ||
        r.target === 'self' && u.no !== no || r.target === 'pet' && u.no !== no+5 ||
        r.target.startsWith('@') && (u.no >= lo+5 || u.name !== r.target.slice(1))) return false;
      const c = claim(u.no);
      if (a === 'revive') return !alive(u) && !c.revive;
      if (!alive(u)) return false;
      if (a === 'mirror') return !!(u.flags & F.MIRROR_READY);
      if (a === 'cure') return CURES.some(f => u.flags & f.flag && !(c.cure & f.flag));
      if (a === 'protect' && r.source && r.percent === 100) return true;
      // 点名群补允许多人同回合出手，自动选招才把队友尚未施放的治疗量算进去。
      const hp = a === 'group' && r.source ? u.hp : u.hp + c.heal;
      return hp < u.maxHp*r.percent/100;
    }).sort((u,v) => a === 'mirror' ? u.hp-v.hp : u.hp/u.maxHp-v.hp/v.maxHp);
    if (targets.length < (a === 'group' ? r.count : 1)) continue;
    if (a === 'protect') {
      if (catching) continue;
      for (const k of (r.source ? s.proSkills : automatic) ?? []) {
        if (!k || k.mp > mp || !allow('P'+k.id)) continue;
        const kind = tacticTarget(k);
        if (kind === 'capture') continue;
        if (kind === 'allyPet') {
          const pet = targets.find(u => u.no >= lo+5);
          if (pet) return 'P|'+X(k.slot)+'|'+X(pet.no);
          continue;
        }
        if ((k.id === 34 || k.id === 35) && me.hp <= me.maxHp * .6) continue;
        if (k.id === 34 && !targets.some(u => u !== me && (k.level >= 100 ||
          (k.level > 50 ? u.no >= lo+5 : u.no === no+5)))) continue;
        return 'P|'+X(k.slot)+'|'+X(kind === 'allies' ? side : no);
      }
      continue;
    }
    for (const u of targets) {
      const m = spells.filter(m => (m.target !== 0 || u.no === no) && (a !== 'cure' ||
        CURES.some(f => u.flags & f.flag && !(claim(u.no).cure & f.flag) && cureMatches(m.memo, f.kw))))
        .sort((a,b) => healAmount(b.memo)-healAmount(a.memo) || a.mp-b.mp)[0];
      const item = m ? undefined : (s.items ?? []).find(i => i && i.slot >= 9 && i.field !== 2 && allow('I'+i.name) && (i.target !== 0 || u.no === no));
      if (!m && !item) continue;
      if (a === 'mirror' && !tryMirror(r.chance)) break;
      const whole = m && isWhole(m.target);
      for (const t of whole ? (a === 'revive' ? ours.filter(v=>!alive(v)) : living) : [u]) {
        const c = claim(t.no);
        if (a === 'revive') c.revive = true;
        if (a === 'heal' || a === 'group') c.heal += healAmount((m || item!).memo);
        if (a === 'cure' && m) for (const f of CURES) if (cureMatches(m.memo,f.kw)) c.cure |= f.flag;
      }
      return (m ? 'J|'+X(m.slot) : 'I|'+X(item!.slot))+'|'+X(whole ? side : u.no);
    }
  }
}
