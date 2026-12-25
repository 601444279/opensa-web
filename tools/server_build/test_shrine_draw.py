"""Run the shrine selector itself with a small, deterministic character fixture."""
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
PATCH = ROOT / 'tools/server_build/patches/0250-shrine-draw.patch'
SOURCE = '\n'.join(line[1:] for line in PATCH.read_text().splitlines()
                   if line.startswith('+') and not line.startswith('+++'))


class ShrineDraw(unittest.TestCase):
    def test_select(self):
        selector = SOURCE[SOURCE.index('enum PrizeGroup'):SOURCE.index('static int shrineGearKey')]
        code = r"""
#include <assert.h>
#include <stdlib.h>
#define arraysizeof(a) (sizeof(a)/sizeof((a)[0]))
enum {CHAR_TRANSMIGRATION,CHAR_LV,CHAR_SHRINE_TASKS,CHAR_QUEST_HABITATS,
      PROFESSION_CLASS,ITEM_NEEDPROFESSION,QUEST_SLOTS=25,CHAR_MAXPETHAVE=5};
static int values[6], events[220];
#define CHAR_getInt(p,k) values[k]
#define CHAR_setInt(p,k,v) (values[k]=(v))
#define NPC_EventCheckFlg(p,k) events[k]
#define ITEMTBL_getInt(id,field) ((id)==2349?1:0)
#define questOwner(p,j) ((j)?-1:0)
static int next=-1;
static int testRoll(void) { return next<0?rand():next; }
#define rand testRoll
""" + selector + r"""
int main(void) {
  int expected[2][GROUPS]={{5000,2000,1200,1000,500,150,50,50,15,15,20},
                            {3500,2000,1500,2000,600,200,100,50,25,15,10}};
  for(int p=0;p<2;p++) {
    int counts[GROUPS]={0};
    for(next=0;next<10000;next++) {
      counts[shrineCategory(p,0)]++;
      assert(shrineGrade(shrineCategory(p,9))>=1);
      assert(shrineGrade(shrineCategory(p,490))>=2);
      assert(shrineGrade(shrineCategory(p,299499))==3);
    }
    for(int g=0;g<GROUPS;g++) assert(counts[g]==expected[p][g]);
  }
  next=-1;
  assert(shrineNext(298482,0)==299493);
  assert(shrineNext(298482,1)==299490);
  assert(shrineNext(298482,2)==299000);
  assert(shrineNext(298482,3)==0);
  int horse[]={15404,15403,15405,15406,15407};
  int turns[]={1,1,2,2,3},levels[]={50,100,50,100,100};
  for(int i=0;i<5;i++) {
    values[0]=turns[i];values[1]=levels[i]-1;
    assert(!shrinePetOpen(0,horse[i]));
    values[1]++;
    assert(shrinePetOpen(0,horse[i]));
  }
  events[54]=events[170]=events[202]=1;
  shrineRemember(0);
  assert(values[2]==0);
  events[203]=events[64]=1;
  values[3]=(1<<12)|(1<<25)|(1<<26);
  shrineRemember(0);
  assert(values[2]==(512|1|4|256|128));
  events[64]=0;shrineRemember(0);assert(values[2]&1);
  values[2]=1;values[0]=1;values[1]=100;
  int tiger=0,horseCount=0;
  srand(250);
  for(int i=0;i<100000;i++) {
    int pet=shrinePick(0,0,QUEST_PET)->pet;
    assert(!pet||pet==194); tiger+=!!pet;
    pet=shrinePick(0,0,RARE_PET)->pet;
    assert(!pet||pet==901||pet==902);horseCount+=!!pet;
  }
  assert(tiger>15000 && tiger<17000 && horseCount>32000 && horseCount<35000);
  for(int t=0;t<6;t++) for(int l=1;l<=101;l+=49) {
    values[0]=t;values[1]=l;
    for(int p=0;p<2;p++) for(int g=0;g<GROUPS;g++) for(int k=0;k<100;k++) {
      const ShrinePrize *r=shrinePick(0,p,g);
      assert(r && (r->pool==BOTH||r->pool==p) && shrineOpen(t,l,r));
      assert(r->id!=2349 && (r->bit==0 || (values[2]&r->bit)));
    }
  }
  values[0]=6;assert(shrinePetOpen(0,15430));
}
"""
        with tempfile.TemporaryDirectory() as d:
            exe = Path(d) / 'draw'
            subprocess.run(['cc','-std=c99','-x','c','-','-o',exe],input=code,text=True,check=True)
            subprocess.run([exe],check=True)

    def test_catalog(self):
        pets = {r['no']:r for r in json.loads((ROOT/'game/src/data/encounter.json').read_text())['pets']}
        rows = re.findall(r'^  \{(CARDS|POINTS|BOTH),(\w+),([\d,]+)\},',SOURCE,re.M)
        self.assertEqual(len(rows),248)
        self.assertEqual(sum(pool=='BOTH' for pool,_,_ in rows),29)
        for pool,kind,fields in rows:
            _,pet,turn,lv,_,event,_ = map(int,fields.split(','))
            if pet and not event:
                name = '来吉卡' if pool=='CARDS' else '神社积分抽奖'
                how = next(h for h in pets[pet]['how'] if h.get('source')==name)
                self.assertEqual(how['trans'],turn,pet)
                if lv>1:
                    self.assertIn(f'{lv}级',how['text'],pet)
