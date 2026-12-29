"""Check actual compiled growth packing and capture gate against every runtime row."""
import subprocess
import sys
import tempfile
from pathlib import Path


def rows(data, name):
    return [s.split(',') for s in (data / name).read_text(encoding='gbk', errors='replace').splitlines()
            if s.strip() and not s.startswith('#')]


def check(build, data):
    src = Path(build) / 'work/server/gmsv'
    data = Path(data)
    bases = {int(r[6]): list(map(int, r[9:13])) for r in rows(data, 'enemybase1.txt')}
    enemies = rows(data, 'enemy1.txt')
    vulnerable = {k for k, v in bases.items() if min(v) < 2 or max(v) > 253}
    stone = [r for r in enemies if r[4] == '599']
    assert len(stone) == 1 and [stone[0][i] for i in (3, 5, 6, 13, 14, 24)] == ['1324','1','1','0','2767','800']
    enemy = (src / 'char/enemy.c').read_text()
    assert enemy.count('petGrowthPack(') >= 9
    assert '!ENEMY_canCapture(defindex)' in (src / 'battle/battle_event.c').read_text()
    assert '!ENEMY_canCapture(enemy_index)' in (src / 'char/pet.c').read_text()
    gate = enemy[enemy.index('int ENEMY_canCapture('):enemy.index('int ENEMY_getEnemyArrayFromTempNo(')]
    program = r"""
#include <assert.h>
#include <stdio.h>
#include "pet_growth.h"
enum { CHAR_WHICHTYPE, CHAR_PETID, CHAR_PETENEMYID, CHAR_TYPEENEMY, ENEMY_TEMPNO, ENEMY_PETFLG };
static int unit[3] = {CHAR_TYPEENEMY}, flag, speciesId, allowed;
#define CHAR_CHECKINDEX(i) ((i)==0)
#define CHAR_getInt(i,k) unit[k]
#define CHAR_getWorkInt(i,k) flag
#define ENEMY_getEnemyArrayFromId(id) (id)
#define ENEMY_CHECKINDEX(i) ((i)>0)
#define ENEMY_getInt(i,k) ((k)==ENEMY_TEMPNO ? speciesId : allowed)
""" + gate + r"""
int main(void) {
  int n, b[4], v[4];
  assert(scanf("%d",&n)==1);
  while(n--) {
    for(int i=0;i<4;i++) assert(scanf("%d",&b[i])==1);
    for(int r=0;r<625;r++) {
      unsigned old=0, expected=0;
      int q=r;
      for(int i=0;i<4;i++,q/=5) {
        v[i]=b[i]+q%5-2;
        old=old*256u+(unsigned)v[i];
        expected=expected*256u+(v[i]<0 ? 0 : v[i]>255 ? 255 : v[i]);
      }
      assert((unsigned)petGrowthPack(v[0],v[1],v[2],v[3])==expected);
      assert((unsigned)petGrowthLegacy(old,b)==expected);
      assert((unsigned)petGrowthLegacy(expected,b)==expected);
    }
  }
  while(scanf("%d%d%d",&unit[2],&speciesId,&allowed)==3) {
    unit[1]=speciesId;
    flag=0; assert(!ENEMY_canCapture(0));
    flag=1; assert(ENEMY_canCapture(0)==allowed);
    unit[1]++; assert(!ENEMY_canCapture(0));
  }
  unit[1]=speciesId=599; flag=allowed=1; assert(!ENEMY_canCapture(0));
}
"""
    lines = [str(len(bases)), *(' '.join(map(str,b)) for b in bases.values()),
             *(' '.join([r[3],r[4],r[13]]) for r in enemies)]
    with tempfile.TemporaryDirectory() as d:
        exe = Path(d) / 'growth'
        subprocess.run(['cc','-I',str(src / 'include'),'-x','c','-','-o',exe],input=program,text=True,check=True)
        subprocess.run([exe], input='\n'.join(lines), text=True, check=True)
    print('templates',len(bases),'rolls',len(bases)*625,'enemies',len(enemies),'risk',len(vulnerable),
          'risk rows',sum(int(r[4]) in vulnerable for r in enemies),
          'marked catchable', [r[3] for r in enemies if int(r[4]) in vulnerable and r[13]=='1'])


if __name__ == '__main__':
    check(*sys.argv[1:])
