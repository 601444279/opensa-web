"""SA_BUILD_OUT 指向已编译的服务端副本。"""
import unittest
from test_claims_final import function, run_c, SOURCE


class MarketVariety(unittest.TestCase):
    def test_rotation(self):
        path = 'char/market.inc'
        villages = (SOURCE/path).read_text().split('static unsigned marketRoll')[0]
        run_c('#include <assert.h>\n#include <stdio.h>\n#include <string.h>\n' +
              villages + function(path, 'static unsigned marketRoll(') +
              function(path, 'static int marketTypes(') + r'''
int main(void) {
  int sizes[11]={0}, missing[6]={0}, doubles=0, total=0;
  for (int v=0; v<24; v++) {
    int absent[6]={0}, present[6]={0};
    for (int batch=249000; batch<250000; ++batch) {
      unsigned seed=marketRoll(villages[v].floor*7919u+batch);
      int a[10], b[10], count[6]={0}, n=marketTypes(seed,a);
      assert(n>=6 && n<=10 && marketTypes(seed,b)==n);
      assert(!memcmp(a,b,n*sizeof(int)));
      sizes[n]++; total+=n;
      for (int i=0; i<n; i++) {
        assert(a[i]>=0 && a[i]<6);
        assert(++count[a[i]]<=3);
      }
      assert(count[2]<=2 && count[4]<=1);
      if (count[2]==2) doubles++;
      for (int i=0; i<6; i++) {
        if (count[i]) present[i]++;
        else { absent[i]++; missing[i]++; }
      }
    }
    for (int i=0;i<6;i++) assert(present[i] && absent[i]);
  }
  for (int n=6;n<=10;n++) assert(sizes[n]>4000 && sizes[n]<5600);
  assert(doubles>0);
  printf("24000 markets, mean %.2f, no pets %d, two pet stalls %d\n",total/24000.,missing[2],doubles);
}
''')


if __name__ == '__main__':
    unittest.main()
