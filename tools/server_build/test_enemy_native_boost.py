"""Compile the server's skill selection and scaling helpers against fixed battle inputs."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


class EnemyNativeBoost(unittest.TestCase):
    def test_native_skills(self):
        patches = Path(__file__).parent / 'patches'
        with tempfile.TemporaryDirectory() as tmp:
            for path in sorted(patches.glob('*.patch')):
                for section in re.split(r'(?m)(?=^--- )', path.read_text(errors='replace')):
                    match = re.search(r'^\+\+\+ b/server/gmsv/battle/(enemy_policy.h|boss_tactics.h|enemy_pool.h)$', section, re.M)
                    if match:
                        subprocess.run(['patch', '-s', str(Path(tmp) / match[1])],
                                       input=section, text=True, check=True)
            policy = (Path(tmp) / 'enemy_policy.h').read_text()
            pool = (Path(tmp) / 'enemy_pool.h').read_text()
            tactics = (Path(tmp) / 'boss_tactics.h').read_text()
        self.assertNotIn("return 210;", tactics)
        helpers = (policy[policy.index('enum { FIELD_MOB'):policy.index('void BATTLE_EnemyStart')]
                   + policy[policy.index('int BATTLE_EnemyBoost('):policy.index('static int EnemyDisabled')]
                   + pool[:pool.index('#include "magic_base.h"')]
                   + pool[pool.index('static int PoolHas'):pool.index('static int EnemyRow')]
                   + tactics[tactics.index('static int EnemyPetAllowed('):tactics.index('static int BossAction')])

        tuning = '\n'.join(line[1:] for line in (patches / '0263-battle-difficulty.patch')
                           .read_text().splitlines() if line.startswith('+') and not line.startswith('+++'))
        source = ('#include <stdio.h>\n' + tuning[:tuning.index('  BattleTuning tuning;')]
                  + tuning[tuning.index('static const BattleTuning'):tuning.index('  pBattle->tuning =')]) + r"""
#include <assert.h>
#define FALSE 0
#define TRUE 1
#define arraysizeof(a) (sizeof(a)/sizeof((a)[0]))
#define SIDE_OFFSET 10
#define BATTLE_ENTRY_MAX 10
#define BATTLE_Index2No(b,c) SIDE_OFFSET
typedef struct { int bossRole; } Entry;
typedef struct { Entry Entry[10]; } Side;
typedef struct { int type, enemyPolicy, enemyTier, bossActor; BattleTuning tuning; Side Side[2]; } BATTLE;
enum { CHAR_TYPEENEMY=1, BATTLE_TYPE_P_vs_E=2 };
static BATTLE BattleArray[] = {{2,1,0}};
static int hp=100, side=1, type=1, slots[7];
#define CHAR_CHECKINDEX(c) ((c)==0)
#define CHAR_WHICHTYPE 1
#define CHAR_WORKBATTLESIDE 1
#define CHAR_getInt(c,k) ((k)==1?type:hp)
enum { CHAR_BASEIMAGENUMBER=4, CHAR_WORKFIXSTR=5, CHAR_WORKFIXTOUGH, CHAR_WORKFIXDEX,
       CHAR_WORKATTACKPOWER, CHAR_WORKDEFENCEPOWER, CHAR_WORKQUICK };
static int stats[11];
#define CHAR_getWorkInt(c,k) ((k)==1?side:(k)==2?100:stats[k])
#define CHAR_setWorkInt(c,k,v) (stats[k]=(v))
#define CHAR_HP 2
#define CHAR_WORKMAXHP 2
#define CHAR_WORKBATTLEINDEX 3
#define BATTLE_CHECKINDEX(b) ((b)==0)
#define CHAR_MAXPETSKILLHAVE 7
#define CHAR_getPetSkill(c,i) slots[i]
#define PETSKILL_getPetskillArray(i) ((i)==65?-1:1)
#define RAND(lo,hi) (hi)
""" + helpers + """
int main(void) {
  BATTLE *b=BattleArray;
  b->tuning = battleDifficulty;
  int wa[7]={0};
  slots[0]=1; slots[1]=2; slots[2]=40;
  assert(EnemyNative(0,wa)==40);
  slots[3]=120; wa[3]=1;
  assert(EnemyNative(0,wa)==40); /* enabled slot never overrides the AI draw */
  slots[2]=130; assert(EnemyNative(0,wa)==120); /* disabled theft */
  wa[2]=1;
  int blocked[]={130,140,210,211,574,607,608,628,688,689};
  for(int i=0;i<arraysizeof(blocked);i++){
    slots[2]=blocked[i];
    assert(EnemyNative(0,wa)==120);
  }
  slots[2]=65; assert(EnemyNative(0,wa)==10);
  slots[2]=200; slots[3]=622;
  assert(EnemyNative(0,wa)==0);
  for(int tier=0;tier<=6;++tier){
    b->enemyTier=tier;
    for(int rank=FIELD_MOB;rank<=LEADER;++rank){
      b->enemyPolicy=rank==FIELD_MOB?1:2;
      b->bossActor=rank==FIELD_MOB?0:rank==LEADER?1:2;
      assert(EnemyRank(b,0)==rank);
      int roles=0;
      for(int roll=0;roll<100;roll++) roles+=EnemyUseRole(rank,roll);
      assert(roles==(rank==LEADER?60:rank==ESCORT?45:35));
      int threshold=rank==FIELD_MOB?35:b->tuning.low;
      int extra=rank==FIELD_MOB?5:b->tuning.extra;
      for(int life=threshold;life<=threshold+1;life++){
        int count=0;
        for(int roll=0;roll<100;roll++) count+=EnemySkillTurn(b,rank,life,roll);
        int chance=battleDifficulty.chance[tier][rank]+extra*(life==threshold);
        assert(count==(chance>100?100:chance));
      }
      const int *rates=battleDifficulty.rates[tier][rank==LEADER?3:rank];
      for(int k=5;k<=10;k++) stats[k]=100;
      BATTLE_EnemyStats(b,0);
      for(int k=5;k<=10;k++) assert(stats[k]==(rank==FIELD_MOB?rates[1+(k-5)%3]:100));
      hp=threshold+1; assert(BATTLE_EnemyBoost(0)==rates[4]);
      hp=threshold; assert(BATTLE_EnemyScale(0,100)==100+rates[4]+(rank==FIELD_MOB?10:b->tuning.power));
      assert(BATTLE_EnemyScale(0,-1)==-1);
      assert(EnemyNativeRate(b,b->tuning.low)==battleDifficulty.chance[tier][3]+b->tuning.extra);
    }
    b->Side[1].Entry[0].bossRole=2;
    hp=100; assert(BATTLE_EnemyBoost(0)==battleDifficulty.rates[tier][2][4]);
    b->Side[1].Entry[0].bossRole=0;
  }
  b->tuning.rates[6][3][4]=12;
  side=0; assert(!BATTLE_EnemyBoost(0));
  side=1; type=0; assert(!BATTLE_EnemyBoost(0));
  type=1; b->type=0; assert(!BATTLE_EnemyBoost(0));
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / 'check'
            subprocess.run(['cc', '-std=c99', '-x', 'c', '-', '-o', exe], input=source, text=True, check=True)
            subprocess.run([exe], cwd=tmp, check=True)


if __name__ == '__main__':
    unittest.main()
