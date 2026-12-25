"""编译合并补丁后的三条道具入口，检查传给战斗系统的参数和扣物次数。"""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest


HERE = Path(__file__).resolve().parent
SOURCE = Path(os.environ.get('SA_SRC', HERE.parents[1] / 'upstream/BismarckDD-Stoneage'))
ITEM = 'server/gmsv/battle/battle_item.c'


class FoodClaims(unittest.TestCase):
    def test_battle_items(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / ITEM
            target.parent.mkdir(parents=True)
            shutil.copy(SOURCE / ITEM, target)
            for patch in sorted((HERE / 'patches').glob('*.patch')):
                for part in re.split(rb'(?m)(?=^--- a/)', patch.read_bytes()):
                    if part.startswith(b'--- a/' + ITEM.encode()):
                        subprocess.run(['patch', '-s', '-p1'], input=part, cwd=tmp, check=True)
            code = target.read_text()
            functions = []
            for name in ('ITEM_useRecovery_Battle', 'ITEM_useImprecate', 'ITEM_useStatusRecovery_Battle'):
                start = code.index('void ' + name + '(')
                functions.append(code[start:code.index('\n}', start) + 2])
            program = STUBS + '\n'.join(functions) + CASES
            subprocess.run(['cc', '-x', 'c', '-', '-o', 'check'], input=program.encode(),
                           cwd=tmp, check=True)
            subprocess.run([str(Path(tmp) / 'check')], cwd=tmp, check=True)


STUBS = r'''
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum {FALSE, BD_KIND_HP, BD_KIND_MP, BD_KIND_CURSE, BD_KIND_BESTOW, BD_KIND_WISHES,
      SPR_hoshi, SPR_heal, SPR_heal2, SPR_heal3, SPR_tyusya,
      BATTLE_ST_END = 2, BattleStatusNameCount = 2};
char *aszStatus[] = {"NULL", "\xB6\xBE"};
char *argText;
int used, powerByKind[6], duration, statusCode = -1, valid = 1;
#define CHAR_CHECKINDEX(i) 1
#define CHAR_getItemIndex(c,s) 1
#define ITEM_CHECKINDEX(i) valid
#define ITEM_getChar(i,k) argText
#define CHAR_getWorkInt(c,k) 0
#define BATTLE_Index2No(b,c) 0
#define CHAR_DelItemMess(c,s,x) (++used)
#define BATTLE_ItemUseDelete(c,s) (++used)
#define LogItem(...) ((void)0)
#define print(...) ((void)0)
#define BATTLE_MultiRecovery(b,a,t,k,v,p,u,r) (assert((t)==8), powerByKind[k]+=(v))
#define BATTLE_ImprecateRecovery(b,a,t,k,v,n,u,r) (powerByKind[k]+=(v), duration=(n))
#define BATTLE_MultiStatusRecovery(b,a,t,s,u,r) (statusCode=(s))
#define NPC_Util_GetStrFromStrWithDelim(arg,key,buf,size) strcpy(buf,strchr(arg,':')+1)
int getStringFromIndexWithDelim(char *src, char *sep, int i, char *out, int size) {
    char *x = strstr(src, sep);
    if (!x) return 0;
    if (i==1) snprintf(out,size,"%.*s",(int)(x-src),src);
    else snprintf(out,size,"%s",x+1);
    return 1;
}
'''

CASES = r'''
int main(void) {
    argText = "\xC6\xF8" "70 " "\xCC\xE5" "500";
    ITEM_useRecovery_Battle(0,8,1);
    assert(used==1 && powerByKind[BD_KIND_HP]==500 && powerByKind[BD_KIND_MP]==70);
    argText = "\xCC\xE5" "50";
    ITEM_useRecovery_Battle(0,8,1);
    argText = "\xC6\xF8" "60";
    ITEM_useRecovery_Battle(0,8,1);
    assert(used==3 && powerByKind[BD_KIND_HP]==550 && powerByKind[BD_KIND_MP]==130);
    argText = "\xC8\xAB";
    ITEM_useStatusRecovery_Battle(0,8,1);
    assert(used==4 && statusCode==0);
    argText = "\xB6\xBE";
    ITEM_useStatusRecovery_Battle(0,8,1);
    assert(used==5 && statusCode==1);
    argText = "?";
    ITEM_useStatusRecovery_Battle(0,8,1);
    assert(used==5 && statusCode==1);
    argText = "\xD6\xE4:5x3";
    ITEM_useImprecate(0,8,1);
    assert(used==6 && powerByKind[BD_KIND_CURSE]==5 && duration==3);
    argText = "\xB6\xF7:100x4";
    ITEM_useImprecate(0,8,1);
    assert(used==7 && powerByKind[BD_KIND_BESTOW]==100 && duration==4);
    argText = "\xD7\xA3:50x3";
    ITEM_useImprecate(0,8,1);
    assert(used==8 && powerByKind[BD_KIND_WISHES]==50 && duration==3);
    valid = 0;
    ITEM_useImprecate(0,8,1);
    ITEM_useRecovery_Battle(0,8,1);
    ITEM_useStatusRecovery_Battle(0,8,1);
    assert(used==8);
}
'''


if __name__ == '__main__':
    unittest.main()
