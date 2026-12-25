"""Run the patched PvE settlement with ordinary player and pet slots."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class KillExperience(unittest.TestCase):
    def test_rewards(self):
        build = Path(os.getenv('SA_BUILD_OUT', 'upstream/_build_mac'))
        code = (build / 'work/server/gmsv/battle/battle.c').read_text(errors='replace')

        def function(signature):
            start = code.index(signature)
            return code[start:code.index('\n}', start)+2] + '\n'

        source = """
#include <assert.h>
#include <stddef.h>
#define _SHARE_EXP
#define BATTLE_ENTRY_MAX 10
#define SIDE_OFFSET 10
#define CHAR_MAXPETHAVE 2
#define FALSE 0
#define BATTLE_ERR_PARAM -1
#define BATTLE_ERR_CHARAINDEX -2
#define BATTLE_ERR_BATTLEINDEX -3
#define BATTLE_S_TYPE_PLAYER 1
#define BATTLE_TYPE_P_vs_E 1
#define BENT_FLG_ULTIMATE 1
typedef struct { int char_index, bid, flg; } BATTLE_ENTRY;
typedef struct { int type; BATTLE_ENTRY Entry[10]; } Side;
struct { Side Side[2]; int norisk, dpbattle, type; } BattleArray[1];
enum { CHAR_HP, CHAR_LV, CHAR_EXP, CHAR_WHICHTYPE, CHAR_ISDIE, CHAR_DEADCOUNT,
       CHAR_KILLPETCOUNT, CHAR_WORKPLAYERINDEX, CHAR_GOLD, CHAR_WORKGETEXP,
       CHAR_WORKRIDEEXP, CHAR_WORKPASSIVEEXP, CHAR_WORKPASSIVERIDEEXP,
       CHAR_TYPEPLAYER, CHAR_TYPEPET };
int data[21][16], multiplier=100;
#define CHAR_getInt(i,k) data[i][k]
#define CHAR_getWorkInt CHAR_getInt
#define CHAR_getFlg CHAR_getInt
#define CHAR_setInt(i,k,v) (data[i][k]=(v))
#define CHAR_setWorkInt CHAR_setInt
#define CHAR_setFlg CHAR_setInt
#define CHAR_CHECKINDEX(i) ((i)>=0 && (i)<=20)
#define CHAR_getCharPet(i,n) ((n)?20:5)
#define CHAR_adventureRate(i) multiplier
#define CHAR_getMaxHaveGold(i) 100000
#define CHAR_setMaxExp(...)
#define CHAR_send_P_StatusString(...)
#define CHAR_PetAddVariableAi(...)
#define BATTLE_CHECKINDEX(i) ((i)==0)
#define BATTLE_CHECKSIDE(i) ((i)==0)
#define BATTLE_No2Index(b,n) BattleArray[b].Side[0].Entry[n].char_index
#define BATTLE_CanMoveCheck(i) ((i)!=2)
#define BATTLE_getRidePet(i) ((i)==0?20:-1)
#define BATTLE_NormalDeadExtra(...)
#define BATTLE_UltimateExtra(...)
#define BATTLE_AddItem(...)
#define BATTLE_AddDuelPoint(...) -4
#define BATTLE_AddExpItem(...) -5
#define getExpShare() 1
#define getSpBattleGold() 1
#define getSpGoldRate() 100
#define min(a,b) ((a)<(b)?(a):(b))
"""
        source += code[code.index('#define EXPGET_MAXLEVEL'):code.index('inline int BATTLE_calcExp')]
        source += 'static ' + function('inline int BATTLE_calcExp')
        for name in ('ClearGetExp', 'AddExp', 'AddProfit'):
            source += function('int BATTLE_' + name + '(')
        start = code.index('    // Count in fiftieths')
        source += 'int xp(int char_index) { int baseExp=data[char_index][CHAR_WORKGETEXP];\n'
        source += code[start:code.index('\n  }', start)]
        source += """
return baseExp;
}
int main(void) {
  BattleArray[0].type=1;
  BattleArray[0].Side[0].type=1;
  for(int i=0;i<20;i++) {
    BattleArray[0].Side[i/10].Entry[i%10]=(BATTLE_ENTRY){i,i,0};
    data[i][CHAR_HP]=100;
    data[i][CHAR_LV]=50;
    data[i][CHAR_EXP]=100;
    data[i][CHAR_WHICHTYPE]=i<5?CHAR_TYPEPLAYER:CHAR_TYPEPET;
  }
  data[5][CHAR_LV]=1;
  data[3][CHAR_HP]=data[10][CHAR_HP]=0;
  int solo[]={0,-1}, combo[]={5,1,-1};
  assert(!BATTLE_AddProfit(0,solo));
  assert(xp(0)==100 && xp(1)==10 && xp(5)==10 && xp(20)==60);
  assert(xp(2)==0 && xp(3)==0);
  data[11][CHAR_HP]=data[12][CHAR_HP]=0;
  assert(!BATTLE_AddProfit(0,combo));
  assert(xp(0)==120 && xp(1)==210 && xp(5)==210 && xp(20)==72);
  assert(data[0][CHAR_GOLD]==150);
  assert(!BATTLE_ClearGetExp(0));
  assert(!xp(0) && !xp(5) && !xp(20));
  data[13][CHAR_HP]=0;
  data[13][CHAR_EXP]=1;
  assert(!BATTLE_AddProfit(0,solo));
  assert(xp(5)==1);
  multiplier=500;
  assert(xp(0)==5 && xp(5)==1 && xp(20)==3);
  assert(!BATTLE_ClearGetExp(0));
  data[0][CHAR_LV]=80;
  data[14][CHAR_HP]=0;
  assert(!BATTLE_AddProfit(0,solo));
  assert(xp(0)==5 && xp(5)==50 && xp(20)==300);
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / 'test'
            subprocess.run(['cc', '-std=c99', '-x', 'c', '-', '-o', exe],
                           input=source, text=True, check=True)
            subprocess.run([exe], check=True)


if __name__ == '__main__':
    unittest.main()
