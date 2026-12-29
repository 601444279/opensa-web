import re
import unittest
from test_claims_final import function, run_c


class SuitKeys(unittest.TestCase):
    def test_old_and_current(self):
        check = function('item/item_event.c', 'void ITEM_CheckSuitEquip(int char_index) {')
        keys = sorted(set(re.findall(r'\bCHAR_[A-Z0-9_]+', check)) - {'CHAR_STARTITEMARRAY'})
        run_c("""
#include <string.h>
#include <assert.h>
#include <stdlib.h>
#define _STATUS_WATERWORD
#define _MAGIC_RESIST_EQUIT
#define _SUIT_ADDENDUM
#define _SUIT_TWFWENDUM
#define _SUIT_ADDPART3
#define _SUIT_ADDPART4
#define CHAR_STARTITEMARRAY 9
enum {""" + ','.join(keys) + """, END };
int w[END], pieces = 2, part = 2034;
char *effect;
#define CHAR_setWorkInt(ch,k,v) (w[k]=(v))
#define CHAR_getWorkInt(ch,k) w[k]
#define CHAR_getItemIndex(ch,i) (i)
#define ITEM_CHECKINDEX(i) ((i)<pieces)
#define ITEM_getInt(i,k) ((k)==ITEM_ID ? part : (1+(i)/3))
#define ITEM_ID 1
#define ITEM_SUITCODE 2
#define ITEM_getChar(i,k) ((i)==0 ? effect : ((i)==3 ? "HP:30|MP:10" : ""))
""" + check + """
int main(void) {
  effect="EA:40|WA:40|FI:40|WI:40|QU:40";
  ITEM_CheckSuitEquip(0);
  assert(!w[CHAR_WORKSUITMAGICRESIST]);
  pieces=3;
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORKSUITMAGICRESIST]==40);
  part=2039;
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORKSUITMAGICRESIST]==40);
  part=0;
  effect="WATER:30";
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORK_WR]==30 && !w[CHAR_WORKSUITMAGICRESIST]);
  effect="FTGH:20";
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORKSUITTGH_P]==20 && !w[CHAR_WORKROUNDHP]);
  effect="FDEX:20";
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORKSUITDEX_P]==20);
  effect="SUITTGHP:5";
  pieces=6;
  ITEM_CheckSuitEquip(0);
  assert(w[CHAR_WORKSUITTGH_P]==5 && w[CHAR_WORKROUNDHP]==30 && w[CHAR_WORKROUNDMP]==10);
}
""")
