"""Exercise the server's boss roster and per-round stat calculation."""
from pathlib import Path
import subprocess
import tempfile
import unittest


class BossParty(unittest.TestCase):
    def test_party(self):
        patch = (Path(__file__).parent / 'patches/0249-boss-party.patch').read_text()
        body = patch[patch.index('+enum { BOSS_GUARD'):patch.index(' static int BATTLE_Init(')]
        source = """
#include <assert.h>
#define BATTLE_ENTRY_MAX 10
#define SIDE_OFFSET 10
#define BATTLE_TYPE_P_vs_E 1
typedef struct { int char_index, bossRole; } BATTLE_ENTRY;
typedef struct { BATTLE_ENTRY Entry[10]; } Side;
typedef struct { int type,bossActor; Side Side[2]; } BATTLE;
BATTLE BattleArray[1];
enum {CHAR_WORKMAXHP, CHAR_WORKFIXSTR, CHAR_WORKFIXTOUGH, CHAR_WORKFIXDEX,
      CHAR_WORKATTACKPOWER, CHAR_WORKDEFENCEPOWER, CHAR_WORKQUICK,
      CHAR_HP, CHAR_WHICHTYPE, CHAR_WORKBATTLEINDEX, CHAR_PETENEMYID, CHAR_TYPEENEMY};
int stats[10][11];
#define CHAR_CHECKINDEX(i) ((i)>=0 && (i)<10)
#define BATTLE_CHECKINDEX(i) ((i)==0)
#define BATTLE_Index2No(b,i) (10+(i))
#define CHAR_getInt(i,k) stats[i][k]
#define CHAR_getWorkInt CHAR_getInt
#define CHAR_setWorkInt(i,k,v) (stats[i][k]=(v))
#define CHAR_setInt CHAR_setWorkInt
""" + '\n'.join(line[1:] for line in body.splitlines() if line.startswith('+')) + """
int main(void) {
  BATTLE *b = BattleArray;
  b->type=1;
  for(int i=0;i<10;i++){
    b->Side[1].Entry[i].char_index=i;
    stats[i][CHAR_WHICHTYPE]=CHAR_TYPEENEMY;
    for(int k=0;k<7;k++) stats[i][k]=100;
  }
  BattleBossParty(b);
  assert(stats[5][0]==100);
  b->bossActor=6;
  stats[9][0]=200;
  BattleBossParty(b);
  int want[][7]={{180,110,110,100,110,110,100},{250,115,120,110,115,120,110},
                 {600,125,130,115,125,130,115}};
  for(int i=0;i<10;i++){
    int r=i==5?2:(i<2||i==9);
    for(int k=0;k<7;k++) assert(stats[i][k]==want[r][k]*(1+(i==9&&k==0)));
    assert(stats[i][CHAR_HP]==stats[i][0]);
  }
  stats[5][CHAR_HP]=222;
  for(int k=0;k<7;k++) stats[5][k]=100;
  BATTLE_BossStats(5);
  assert(stats[5][0]==600 && stats[5][CHAR_HP]==222);
  stats[5][CHAR_WHICHTYPE]=0;
  BATTLE_BossStats(5);
  assert(stats[5][0]==600);
  for(int i=0;i<10;i++){
    b->Side[1].Entry[i].bossRole=0;
    if(i>1)b->Side[1].Entry[i].char_index=-1;
  }
  b->bossActor=1;
  stats[1][CHAR_PETENEMYID]=722;
  BattleBossParty(b);
  assert(b->Side[1].Entry[0].bossRole==BOSS_LEADER && !b->Side[1].Entry[1].bossRole);
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / 'party'
            subprocess.run(['cc', '-x', 'c', '-', '-o', exe], input=source, text=True, check=True)
            subprocess.run([exe], check=True)
