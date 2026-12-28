"""Run against the patched Mac build directory passed on the command line."""
from pathlib import Path
import subprocess
import sys
import tempfile


def check(build):
    src = Path(build) / 'work/server/gmsv'
    pet = (src / 'char/pet.c').read_text().split('int PET_createPetFromCharaIndex(')[1]
    char = (src / 'char/char.c').read_text().split('static void CHAR_initcharWorkInt(int index) {')[1]
    policy = (src / 'battle/enemy_policy.h').read_text()
    # Exercise actual copy statements, bare stat formulas and initial growth record.
    fields = ['VITAL', 'STR', 'TOUGH', 'DEX', 'ALLOCPOINT', 'PETRANK', 'LV', 'HP']
    copies = [next(line for line in pet.splitlines() if f'CharNew.data[CHAR_{k}] =' in line) for k in fields]
    for k, line in zip(fields, copies):
        assert f'CHAR_getInt(enemy_index, CHAR_{k});' in line
    source = r"""
#include <assert.h>
#include <stdio.h>
enum { CHAR_VITAL, CHAR_STR, CHAR_TOUGH, CHAR_DEX, CHAR_ALLOCPOINT, CHAR_PETRANK,
CHAR_LV, CHAR_HP, CHAR_WORKMAXHP, CHAR_WORKFIXSTR, CHAR_WORKFIXTOUGH, CHAR_WORKFIXDEX,
CHAR_WORKFIXVITAL, CHAR_WORKATTACKPOWER, CHAR_WORKDEFENCEPOWER, CHAR_WORKQUICK,
CHAR_YHP, CHAR_YATK, CHAR_YDEF, CHAR_YQUICK, CHAR_YLV, CHAR_WHICHTYPE, CHAR_TYPEENEMY };
typedef struct {int data[24];} Unit;
typedef struct {int bossActor, enemyPolicy, enemyTier; struct {int rates[7][1][5];} tuning;} BATTLE;
static Unit unit[2];
#define CHAR_getInt(i,k) unit[i].data[k]
#define CHAR_setInt(i,k,v) (unit[i].data[k]=(v))
#define CHAR_getWorkInt CHAR_getInt
#define CHAR_setWorkInt CHAR_setInt
#define EnemyHuman(i) 0
#define _PETCOM_
""" + policy[policy.index('void BATTLE_EnemyStats('):policy.index('static int EnemyDisabled')] + """
static void bare(int index) {
  float hp;
""" + char[char.index('  CHAR_setWorkInt(index, CHAR_WORKFIXDEX,'):char.index('#ifdef _ITEMSET5_TXT')] + char[char.index('  hp = (CHAR_getInt(index, CHAR_VITAL)'):char.index('  CHAR_setWorkInt(index, CHAR_WORKMAXMP,')] + """
  if(CHAR_getInt(index, CHAR_HP)>hp) CHAR_setInt(index, CHAR_HP, (int)hp);
}
int main(void) {
  int enemy_index=0,newindex=1;
  int rates[]={100,117,133,150,167,183,200}, atk[]={100,101,102,103,103,104,105};
  for(int t=0;t<=6;t++) for(int n=0;n<3;n++){
    Unit CharNew={0};
    unit[0]=(Unit){{10000,10000,10000,10000,0x17181920,2,50,700}};
    CHAR_setInt(0,CHAR_WHICHTYPE,CHAR_TYPEENEMY);
    bare(0);
    BATTLE b={.enemyPolicy=1,.enemyTier=t};
    for(int i=1;i<=3;i++) b.tuning.rates[t][0][i]=atk[t];
    BATTLE_EnemyStats(&b,0);
    assert(CHAR_getInt(0,CHAR_WORKFIXSTR)==125*atk[t]/100);
    int full=7*rates[t], left=n==0?1:n==1?full/2:full;
    CHAR_setInt(0,CHAR_WORKMAXHP,full);
    CHAR_setInt(0,CHAR_HP,left);
""" + '\n'.join(copies) + """
    unit[1]=CharNew;
    bare(1);
""" + pet.split('CHAR_complianceParameter(newindex);',1)[1].split('  CHAR_setWorkInt(newindex, CHAR_WORKPLAYERINDEX',1)[0] + """
    assert(CHAR_getInt(1,CHAR_HP)==(n==0?1:700*left/full));
    assert(CHAR_getInt(1,CHAR_YHP)==700 && CHAR_getInt(1,CHAR_YLV)==50);
    assert(CHAR_getInt(1,CHAR_YATK)==125 && CHAR_getInt(1,CHAR_YDEF)==125 && CHAR_getInt(1,CHAR_YQUICK)==100);
    assert(CHAR_getInt(1,CHAR_ALLOCPOINT)==0x17181920 && CHAR_getInt(1,CHAR_PETRANK)==2);
  }
  puts("capture tiers 0-6: 21 cases passed");
}
"""
    with tempfile.TemporaryDirectory() as tmp:
        exe = Path(tmp) / 'capture'
        subprocess.run(['cc', '-x', 'c', '-', '-o', exe], input=source, text=True, check=True)
        subprocess.run([exe], cwd=tmp, check=True)


if __name__ == '__main__':
    check(sys.argv[1])
