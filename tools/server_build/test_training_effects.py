"""SA_BUILD_OUT 指向打完补丁的服务端目录。"""
from test_claims_final import DUCK, function, run_c, SOURCE, ROOT
import unittest
import re


class Effects(unittest.TestCase):
    def test_wolf_and_rage(self):
        path = ROOT/'upstream/_run_test/gmsv/data/petskill2.txt'
        options = {int(c[6]): c[3] for line in path.read_bytes().splitlines()
                   if not line.startswith(b'#') and len(c:=line.split(b','))==12 and c[6].isdigit()}
        args = ''.join('char o%d[]={%s,0};\n'%(n,','.join(map(str,options[n]))) for n in (541,651))
        run_c(args + r'''
#include <assert.h>
#include <string.h>
#include <stdio.h>
enum {FALSE,TRUE,CHAR_WORKBATTLECOM1,CHAR_WORKBATTLECOM2,CHAR_WORKBATTLECOM3,CHAR_WORKBATTLEMODE,
CHAR_WORKDEFENCEPOWER,CHAR_WORKFIXTOUGH,CHAR_WORKFIXDEX,CHAR_WORKFIXSTR,CHAR_WORKATTACKPOWER,
CHAR_WORKQUICK,CHAR_WORKMAXHP,BATTLE_COM_NONE,BATTLE_COM_ATTACK,BATTLE_COM_S_EXPLODE,
BATTLE_COM_S_WILDVIOLENTATTACK,BATTLE_CHARMODE_C_OK,BATTLE_TYPE_P_vs_P};
int v[32],hp,high;
struct {int type;} BattleArray[1];
#define print(...) ((void)0)
#define CHAR_getWorkInt(i,k) v[k]
#define CHAR_setWorkInt(i,k,a) (v[k]=(a))
#define CHAR_getInt(i,k) hp
#define CHAR_SETWORKINT_LOW(i,k,a) (v[k]=(a))
#define CHAR_SETWORKINT_HIGH(i,k,a) (high=(a))
#define PETSKILL_getInt(i,k) i
#define PETSKILL_getChar(i,k) ((i)==541?o541:o651)
#define CHAR_WORKBATTLEINDEX 0
''' + function('battle/pet_skill.c','int PETSKILL_Explode(')
            + function('battle/pet_skill.c','int PETSKILL_WildViolentAttack(') + r'''
int main(void){
  v[CHAR_WORKFIXTOUGH]=v[CHAR_WORKFIXSTR]=v[CHAR_WORKFIXDEX]=v[CHAR_WORKMAXHP]=100;
  for(hp=59;hp<=60;hp++) assert(!PETSKILL_Explode(0,10,919,NULL));
  assert(PETSKILL_Explode(0,10,919,NULL));
  assert(v[CHAR_WORKBATTLECOM1]==BATTLE_COM_S_EXPLODE && v[CHAR_WORKDEFENCEPOWER]==70);
  assert(PETSKILL_Explode(0,10,582,NULL));
  assert(v[CHAR_WORKBATTLECOM1]==BATTLE_COM_ATTACK && v[CHAR_WORKBATTLECOM3]==0);
  assert(PETSKILL_WildViolentAttack(0,10,541,NULL));
  assert(v[CHAR_WORKATTACKPOWER]==200 && v[CHAR_WORKDEFENCEPOWER]==70 && high==30);
  assert(PETSKILL_WildViolentAttack(0,10,651,NULL));
  assert(v[CHAR_WORKATTACKPOWER]==160 && v[CHAR_WORKDEFENCEPOWER]==10 && v[CHAR_WORKQUICK]==160);
}
''')

    def test_birth_and_dolphin(self):
        from innate_skills import BIRTH
        data = ROOT/'upstream/_run_test/gmsv/data'
        def table(name):
            return {int(c[6]): c for line in (data/name).read_bytes().splitlines()
                    if not line.startswith(b'#') and len(c:=line.split(b','))>6 and c[6].isdigit()}
        pets = table('enemybase1.txt')
        skills = table('petskill2.txt')
        for n,(gfx,skill,_) in BIRTH.items():
            self.assertEqual(int(pets[n][36]),gfx)
            self.assertEqual(int(pets[n][28 if n in (957,958,959,960,1277,1278) else 27]),skill)
            self.assertIn(skill,skills)
        option = ','.join(map(str,skills[646][3]))
        run_c('unsigned char option[] = {'+option+',0};'+r'''
#include <string.h>
#include <stdlib.h>
#include <assert.h>
enum { FALSE, TRUE };
int roll, magic;
#define rand() roll
#define PETSKILL_getChar(a,b) ((char*)option)
#define CHAR_setWorkInt(a,b,c) ((void)0)
#define CHAR_SETWORKINT_HIGH(a,b,c) ((void)0)
#define CHAR_SETWORKINT_LOW(a,b,c) (magic=(c))
int getStringFromIndexWithDelim(char *src,char *sep,int n,char *out,int len) {
    while (--n) {src=strchr(src,*sep); if (!src) return 0; src++;}
    size_t k=strcspn(src,sep);
    assert(k<len);
    memcpy(out,src,k); out[k]=0; return 1;
}
''' + function('battle/pet_skill.c','int PETSKILL_Combined(') + r'''
int main(void) {
    for (roll=0;roll<10;roll++) {
        assert(PETSKILL_Combined(0,20,0,NULL));
        assert(magic==20+roll%5);
    }
}
''')

    def test_substitutes(self):
        from innate_skills import SUBSTITUTES, TEACHABLE
        data = ROOT/'upstream/_run_test/gmsv/data'
        skills = {int(c[6]): c for line in (data/'petskill2.txt').read_bytes().splitlines()
                  if not line.startswith(b'#') and len(c:=line.split(b','))==12 and c[6].isdigit()}
        magic = {int(c[4]) for line in (data/'magic.txt').read_bytes().splitlines()
                 if not line.startswith(b'#') and len(c:=line.split(b','))>4 and c[4].isdigit() and c[2]==b'MAGIC_AttMagic'}
        shop = (data/'npc/genout/psks_1003_18_13').read_bytes().split(b'pet_skill:')[1].splitlines()[0]
        self.assertEqual([int(n) for n in shop.split(b',') if int(n)>=920],list(TEACHABLE))
        calls, funcs, opts, kinds = [], set(), [], []
        for n in range(920,937):
            _,source,name,_,_,pets = SUBSTITUTES[n]
            row = skills[n]
            self.assertEqual(row[0].decode('gbk'),name+'(代用)')
            self.assertEqual(row[2],skills[source][2])
            self.assertEqual(bool(pets),n in (*TEACHABLE,921))
            fn = row[2].decode()
            funcs.add(fn)
            kinds.append('"'+row[5].decode()+'"')
            opts.append('{'+','.join(map(str,(*row[3],0)))+'}')
            for pet in [1,12,813,123,124,2421,*pets]:
                calls.append(f'assert(PETSKILL_TemplateAllowed({n},{pet})=={int(pet in pets)});')
            calls.append(f'v[CHAR_WORKBATTLECOM1]=0; assert({fn}(0,10,{n},NULL)); assert(v[CHAR_WORKBATTLECOM1]);')
            if fn=='PETSKILL_Combined':
                _,count,*spells=row[3].split(b'|')
                self.assertEqual(int(count),len(spells))
                for i,spell in enumerate(map(int,spells)):
                    self.assertIn(spell,magic)
                    calls.append(f'roll={i}; assert({fn}(0,10,{n},NULL)); assert(v[CHAR_WORKBATTLECOM3]=={spell});')
            if n in (922,923,926,930):
                calls.append('assert(v[CHAR_WORKQUICK]==%d);'%(180 if n==930 else 130))
            if n in (923,926,930,934):
                calls.append('assert(v[CHAR_WORKATTACKPOWER]==%d);'%{923:130,926:130,930:180,934:150}[n])
            if n==930:
                calls.append('assert(v[CHAR_WORKDEFENCEPOWER]==30);')
        funcs.add('PETSKILL_TemplateAllowed')
        code = ''.join(function('battle/pet_skill.c','int '+fn+'(') for fn in sorted(funcs))
        commands = sorted(set(re.findall(r'\bBATTLE_COM_[A-Z0-9_]+',code)))
        run_c('char opts[][64]={'+','.join(opts)+'}; char *lists[]={'+','.join(kinds)+'};\n'
              +'enum { NONE,'+','.join(commands)+'};\n'+r'''
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum {FALSE, TRUE, CHAR_WORKBATTLECOM1, CHAR_WORKBATTLECOM2, CHAR_WORKBATTLECOM3, CHAR_WORKBATTLEMODE,
CHAR_WORKDEFENCEPOWER, CHAR_WORKFIXTOUGH, CHAR_WORKFIXDEX, CHAR_WORKFIXSTR, CHAR_WORKATTACKPOWER,
CHAR_WORKQUICK, CHAR_SKILLDEXPOWER, CHAR_MAGICPETMP, CHAR_WORKPLAYERINDEX, BATTLE_CHARMODE_C_OK,
PETSKILL_OPTION, PETSKILL_KINDCODE};
int roll,v[32];
#define CHAR_CHECKINDEX(i) 1
#define CHAR_talkToCli(...) ((void)0)
#define print(...) ((void)0)
#define rand() roll
#define CHAR_getWorkInt(i,k) v[k]
#define CHAR_setWorkInt(i,k,a) (v[k]=(a))
#define CHAR_SETWORKINT_LOW(i,k,a) (v[k]=(a))
#define CHAR_SETWORKINT_HIGH(i,k,a) ((void)0)
#define PETSKILL_getInt(i,k) (i)
#define PETSKILL_getChar(i,k) ((k)==PETSKILL_KINDCODE?lists[(i)-920]:opts[(i)-920])
int getStringFromIndexWithDelim(char *src,char *sep,int n,char *out,int len) {
    while (--n) {src=strchr(src,*sep); if (!src) return 0; src++;}
    size_t k=strcspn(src,sep);
    assert(k<len);
    memcpy(out,src,k); out[k]=0; return 1;
}
'''+code+'''
int main(void) {
  v[CHAR_WORKFIXTOUGH]=v[CHAR_WORKFIXSTR]=v[CHAR_WORKFIXDEX]=100;
'''+'\n'.join(calls)+'\n}\n')

    def test_combat(self):
        event = 'battle/battle_event.c'
        run_c(DUCK + r'''
#undef BATTLE_EnemyScale
#define BATTLE_EnemyScale(a,b) (b)
#define CHAR_ARM 2
#define CHAR_BODY 1
#define ITEM_CRITICAL 99
#define CHAR_GETWORKINT_LOW(a,b) 0
#define CHAR_CHECKINDEX(i) 1
#define BATTLE_GetAttr(i,p) ((p)[1]=60,(p)[2]=40)
#define _FIX_MAGIC_RESIST
#define BATTLE_COM_S_DOOM 99
#define BATTLE_ST_NOCAST 10
#define BATTLE_ST_PARALYSIS 2
#define BATTLE_ST_END 11
#define BATTLE_TYPE_P_vs_P 0
#define arraysizeof(x) (sizeof(x)/sizeof(*x))
enum {CHAR_WORK_F_PROFICIENCY, CHAR_WORK_I_PROFICIENCY, CHAR_WORK_T_PROFICIENCY,
CHAR_WORK_F_RESIST, CHAR_WORK_I_RESIST, CHAR_WORK_T_RESIST,
CHAR_WORK_F_SUIT, CHAR_WORK_I_SUIT, CHAR_WORK_T_SUIT, CHAR_WORKBATTLEINDEX};
struct {int type;} BattleArray[1];
int StatusTbl[11], RegTbl[11];
float gCriticalPara=10;
''' + function(event,'static int BATTLE_CriticalCheckPlayer(')
              + function(event,'int PET_PetskillPropertyEvent(')
              + function(event,'int BATTLE_StatusAttackCheck(')
              + '#define _PROFESSION_ADDSKILL\n#ifdef _PROFESSION_ADDSKILL\n'
              + function('battle/battle_magic.c','int PROFESSION_MAGIC_GET_DAMAGE(')
              + r'''
int main(void) {
  int attr[5]={0}, per=0;
  assert(PET_PetskillPropertyEvent(0,1,NULL,attr,5));
  assert(attr[0]==60 && attr[1]==40 && !attr[2] && !attr[3] && !attr[4]);
  ids[2]=10; points[2]=4; ids[9]=1300; points[9]=80;
  assert(BATTLE_CriticalCheckPlayer(0,1)==200);
  ids[3]=1300; points[3]=1;
  assert(BATTLE_CriticalCheckPlayer(0,1)==250);
  ids[3]=0;
  assert(BATTLE_CriticalCheckPlayer(0,1)==200);
  int element[]={3,2,1,3,3,2,1,3};
  for(int i=0;i<8;i++){
    ids[1]=2907+i*5;
    for(int k=1;k<=3;k++)
      assert(PROFESSION_MAGIC_GET_DAMAGE(0,1,k,100,0)==(k==element[i]?90:100));
  }
  ids[1]=0;
  assert(PROFESSION_MAGIC_GET_DAMAGE(0,1,3,100,0)==100);
  ids[4]=20643;
  BATTLE_StatusAttackCheck(0,1,10,60,5,1,&per); assert(per==35);
  BATTLE_StatusAttackCheck(0,1,3,60,5,1,&per); assert(per==50);
  ids[4]=0;
  BATTLE_StatusAttackCheck(0,1,10,60,5,1,&per); assert(per==50);
}
''')

    def test_pool(self):
        src = (SOURCE/'char/market.inc').read_text()
        pool = list(map(int,re.findall(r'\d+',src.split('int oldGear[] = {')[1].split('};')[0])))
        self.assertEqual(len(pool),846)
        self.assertEqual(len(set(pool)),846)
        rows = (ROOT/'upstream/_run_test/gmsv/data/itemset6.txt').read_bytes().splitlines()
        items = {int(c[16]):c for row in rows if not row.startswith(b'#') and len(c:=row.split(b','))>22 and c[16].isdigit()}
        for n in pool:
            self.assertTrue(0 < int(items[n][18]) <= 1000000 and int(items[n][22]) <= 140, n)
            self.assertNotRegex(items[n][0].decode('gbk'), '测试|敌人专用|PK用|领取证')


if __name__ == '__main__':
    unittest.main()
