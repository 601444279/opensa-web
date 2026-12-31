import type { Pet } from '../net/status.ts';
import { GRADES, gradeTip, loadPetBase, petBase, petGrowth } from './petgrowth.ts';

// 宠物仓库领回窗（seqno 267）解析与成长评级着色。
//
// 服务端接口说明（不改存档，仅扩展领回窗每行末尾的可选展示数据）：
// - 旧格式（保持兼容）：
//     LV. <level> MaxHP <maxHp> <name> #<gfx>
// - 扩展格式 A（推荐，透传寄存宠现有内存字段，客户端复用 petGrowth 与身上宠物统一口径）：
//     LV. <level> MaxHP <maxHp> <name> #<gfx> @<petId>,<trans>,<atk>,<def>,<quick>,<ylv>,<yhp>,<yatk>,<ydef>,<yquick>,<petRank>,<allocPoint>,<peakGrowth>,<perfectTurn>[,<exact>,<hpGain>,<atkGain>,<defGain>,<quickGain>[,<fullTurns>]]
//   字段说明：petId=enemybase 模板号；trans=转生次数；atk/def/quick=当前裸攻防敏；
//   ylv/yhp/yatk/ydef/yquick=起始等级与起始四维（无则 0）；petRank=成长档 0~5（无则 -1 或空）；
//   allocPoint=成长点打包值（支持十进制或 0x 十六进制，无则 0）；peakGrowth=峰值总成长；perfectTurn=四项完美时转数加一（无则 0）。
// - 扩展格式 B（轻量，直接下发成长评级名称）：
//     LV. <level> MaxHP <maxHp> <name> #<gfx> @grade:<评级名>
//   或 LV. <level> MaxHP <maxHp> <name> #<gfx> [<评级名>]
//   评级名取自：完美、极品、卓越、稀有、优秀、普通、孱弱。

const PERFECT_COLOR = '#ffdf58';
const GRADE_COLORS = new Map<string, string>([
  ['完美', PERFECT_COLOR],
  ...GRADES.map((g): [string, string] => [g.name, g.color]),
]);

export type PoolPetStats = Pick<Pet, 'level' | 'maxHp' | 'atk' | 'def' | 'quick'> & Partial<Pet>;

export interface PoolPetEntry {
  slot: number;
  name: string;
  level: number;
  maxHp: number;
  gfx: number;
  pet?: PoolPetStats;
  gradeName?: string;
}

export interface PetPoolPage {
  page: number;
  pages: number;
  count: number;
  capacity: number;
  pets: PoolPetEntry[];
}

export function petGradeColor(name: string): string | undefined {
  return GRADE_COLORS.get(name);
}

function parseIntField(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = /^0[xX][0-9a-fA-F]+$/.test(raw) ? Number.parseInt(raw, 16) : Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

function parsePetStats(
  raw: string,
  base: { name: string; level: number; maxHp: number; gfx: number },
): PoolPetStats | null {
  const parts = raw.split(',');
  if (parts.length < 1 || (parts.length > 14 && parts.length !== 19 && parts.length !== 20)) return null;
  const nums = parts.map(parseIntField);
  if (nums.some((n) => n !== undefined && Number.isNaN(n))) return null;
  const petId = nums[0];
  if (!petId || petId <= 0) return null;
  const pet: PoolPetStats = {
    name: base.name,
    gfx: base.gfx,
    level: base.level,
    maxHp: base.maxHp,
    petId,
    transmigration: nums[1] ?? 0,
    atk: nums[2] ?? 0,
    def: nums[3] ?? 0,
    quick: nums[4] ?? 0,
  };
  if (nums[5] !== undefined && nums[5] > 0) pet.ylv = nums[5];
  if (nums[6] !== undefined && nums[6] >= 0 && parts[6] !== '') pet.yhp = nums[6];
  if (nums[7] !== undefined && nums[7] >= 0 && parts[7] !== '') pet.yatk = nums[7];
  if (nums[8] !== undefined && nums[8] >= 0 && parts[8] !== '') pet.ydef = nums[8];
  if (nums[9] !== undefined && nums[9] >= 0 && parts[9] !== '') pet.yquick = nums[9];
  if (nums[10] !== undefined && nums[10] >= 0) pet.petRank = nums[10];
  if (nums[11] !== undefined && nums[11] > 0) pet.allocPoint = nums[11];
  if (nums[12] !== undefined && nums[12] > 0) pet.peakGrowth = nums[12];
  if (nums[13] !== undefined && nums[13] > 0) pet.perfectTurn = nums[13];
  if (parts.length >= 19) pet.growthData = [base.level, ...parts.slice(14)].join(',');
  return pet;
}

export function parsePetPool(lines: string[], start: number): PetPoolPage | null {
  if (start < 0) return null;
  const header = lines
    .slice(0, start)
    .join('\n')
    .match(/请选择宠物[（(]第\s*(\d+)\/(\d+)\s*页[，,]\s*寄放了\s*(\d+)\/(\d+)\s*只[）)]/);
  if (!header) return null;

  const pets: PoolPetEntry[] = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const m = line.match(/^\s*LV\.\s*(\d+)\s+MaxHP\s+(\d+)\s+(.+?)\s+#(\d+)(?:\s+(.*))?\s*$/);
    if (!m) return null;
    const level = Number(m[1]);
    const maxHp = Number(m[2]);
    const name = m[3];
    const gfx = Number(m[4]);
    const suffix = m[5]?.trim() ?? '';
    const entry: PoolPetEntry = { slot: i - start + 1, name, level, maxHp, gfx };
    if (suffix) {
      const tag = suffix.match(/^(?:@grade:([^\s]+)|\[([^\s\]]+)\])$/);
      if (tag) {
        const gradeName = tag[1] ?? tag[2];
        if (!petGradeColor(gradeName)) return null;
        entry.gradeName = gradeName;
      } else if (suffix.startsWith('@')) {
        const pet = parsePetStats(suffix.slice(1), { name, level, maxHp, gfx });
        if (!pet) return null;
        entry.pet = pet;
      } else {
        return null;
      }
    }
    pets.push(entry);
  }

  return {
    page: Number(header[1]),
    pages: Number(header[2]),
    count: Number(header[3]),
    capacity: Number(header[4]),
    pets,
  };
}

export function resolvePoolPetGrade(entry: PoolPetEntry): { color: string; tip: string } | null {
  if (entry.pet?.petId) {
    const growth = petGrowth(entry.pet);
    if (growth.grade) {
      return { color: growth.grade.color, tip: gradeTip(growth).split('\n')[0] };
    }
  }
  if (entry.gradeName) {
    const color = petGradeColor(entry.gradeName);
    if (color) return { color, tip: entry.gradeName };
  }
  return null;
}

export function applyPoolPetGrade(
  entry: PoolPetEntry,
  apply: (color: string, tip: string) => void,
): Promise<void> | void {
  const finish = () => {
    const resolved = resolvePoolPetGrade(entry);
    if (resolved) apply(resolved.color, resolved.tip);
  };
  if (entry.pet?.petId && !petBase(entry.pet.petId)) {
    return loadPetBase().then(finish);
  }
  finish();
}
