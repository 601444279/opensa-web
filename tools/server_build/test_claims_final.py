"""对合并后的生产函数做确定性测试。先编译，再指定 SA_BUILD_OUT 运行。"""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from test_food_claims import STUBS

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(os.environ.get('SA_BUILD_OUT', ROOT/'upstream/_build_claims259'))/'work/server/gmsv'


def function(path, signature):
    code = (SOURCE/path).read_text()
    start = code.index(signature)
    return code[start:code.index('\n}',start)+2] + '\n'


def run_c(code):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['cc','-x','c','-','-o','check'],cwd=d,input=code.encode(),check=True)
        subprocess.run(['./check'],cwd=d,check=True)


class ClaimsFinal(unittest.TestCase):
    def test_equipment(self):
        run_c(DUCK + function('battle/battle_event.c','static int BATTLE_EquippedAvoid(')
              + function('battle/battle_event.c','static BOOL BATTLE_DuckCheck(int attackindex, int defindex) {')
              + DUCK_TEST)

    def test_recovery(self):
        run_c(STUBS + TEAM + function('battle/battle_item.c','void ITEM_useRecovery_Battle(')
              + function('item/item_event.c','static int ITEM_teamRecovery(')
              + function('item/item_event.c','void ITEM_useRecovery(int ')
              + TEAM_TEST)


DUCK = r'''
#include <stdlib.h>
#include <math.h>
#include <assert.h>
#include <string.h>
typedef int BOOL;
enum {FALSE, TRUE, CHAR_TYPEPLAYER, CHAR_TYPEPET, CHAR_TYPEENEMY, CHAR_WORKBATTLECOM1,
CHAR_WORKFIXDEX, CHAR_WORKFIXLUCK, CHAR_WORKDRUNK, CHAR_WORKBATTLEFLG,
BATTLE_COM_GUARD, BATTLE_COM_S_CHARGE_OK, BATTLE_COM_JYUJYUTU, BATTLE_COM_S_HECTOR,
BATTLE_COM_S_NOGUARD, ITEM_BOW, ITEM_ID, ITEM_MODIFYAVOID};
#define CHAR_EQUIPPLACENUM 9
#define CHAR_BATTLEFLG_NODUCK 1
#define CHAR_BATTLEFLG_ABIO 2
#define KAWASHI_MAX_RATE 75
int ids[10], points[10], work[2][32], roll, gWeponType, gBattleDuckModyfy;
float gDuckPer, gKawashiPara;
#define CHAR_getInt(c,k) CHAR_TYPEPLAYER
#define CHAR_getWorkInt(c,k) work[c][k]
#define CHAR_getItemIndex(c,s) (s)
#define ITEM_CHECKINDEX(i) (ids[i]!=0)
#define ITEM_getInt(i,k) ((k)==ITEM_ID?ids[i]:points[i])
#define BATTLE_GetDamageReact(c) 0
#define BATTLE_CanMoveCheck(c) 1
#define PETSKILL_getChar(a,b) NULL
#define BATTLE_EnemyScale(a,b) 0
#define RAND(a,b) roll
'''
DUCK_TEST = r'''
int main(void){
  roll=2; assert(!BATTLE_DuckCheck(0,1));
  ids[9]=19315; points[9]=10;
  ids[3]=18478; points[3]=9;
  roll=900; assert(BATTLE_DuckCheck(0,1));
  roll=901; assert(!BATTLE_DuckCheck(0,1));
  for (int k=18479;k<=18530;k++) {
    ids[3]=k; points[3]=5;
    roll=500; assert(BATTLE_DuckCheck(0,1));
    roll=501; assert(!BATTLE_DuckCheck(0,1));
  }
  ids[4]=19315; points[4]=10;
  roll=1500; assert(BATTLE_DuckCheck(0,1));
  roll=1501; assert(!BATTLE_DuckCheck(0,1));
  work[1][CHAR_WORKFIXLUCK]=70;
  roll=7501; assert(!BATTLE_DuckCheck(0,1));
  roll=7500; assert(BATTLE_DuckCheck(0,1));
  work[1][CHAR_WORKBATTLEFLG]=CHAR_BATTLEFLG_NODUCK;
  assert(!BATTLE_DuckCheck(0,1));
  work[1][CHAR_WORKBATTLEFLG]=work[1][CHAR_WORKFIXLUCK]=ids[3]=ids[4]=0;
  roll=2; assert(!BATTLE_DuckCheck(0,1));
}
'''
TEAM = r'''
#undef CHAR_getWorkInt
#undef BATTLE_MultiRecovery
enum {TRUE=1,BATTLE_CHARMODE_INIT,CHAR_WORKBATTLEINDEX,CHAR_WORKBATTLEMODE,CHAR_WORKBATTLESIDE};
int side, itemId, target, calls;
#define CHAR_getWorkInt(c,k) ((k)==CHAR_WORKBATTLEMODE?3:side)
enum {ITEM_TARGET_ALLMYSIDE=2};
#define ITEM_getInt(i,k) (itemId==21157 ? 1 : 2)
#define ITEM_useRecovery_Field(...) assert(0)
#define BATTLE_MultiRecovery(b,a,t,k,v,p,u,r) (assert((t)==target), calls++,powerByKind[k]+=(v))
'''
TEAM_TEST = r'''
int main(void){
  for(itemId=21151;itemId<=21156;itemId++) for(side=0;side<2;side++){
    int big=itemId<=21152;
    argText=big?"\xC6\xF8" "30" "\xCC\xE5" "200":"\xC6\xF8" "20" "\xCC\xE5" "160";
    calls=used=powerByKind[BD_KIND_HP]=powerByKind[BD_KIND_MP]=0;
    target=20+side;
    ITEM_useRecovery(0,1-side,1);
    assert(calls==2 && used==1);
    assert(powerByKind[BD_KIND_HP]==(big?200:160));
    assert(powerByKind[BD_KIND_MP]==(big?30:20));
  }
  for(itemId=1596;itemId<=1597;itemId++) for(side=0;side<2;side++){
    argText=itemId==1596?"\xC6\xF8" "30":"\xC6\xF8" "60";
    calls=used=powerByKind[BD_KIND_HP]=powerByKind[BD_KIND_MP]=0;
    target=20+side;
    ITEM_useRecovery(0,1-side,1);
    assert(calls==1 && used==1 && !powerByKind[BD_KIND_HP]);
    assert(powerByKind[BD_KIND_MP]==(itemId==1596?30:60));
  }
  itemId=21157; target=7;
  ITEM_useRecovery(0,7,1); assert(used==2);
  valid=0; ITEM_useRecovery(0,7,1); assert(used==2);
}
'''

if __name__=='__main__':
    unittest.main()
