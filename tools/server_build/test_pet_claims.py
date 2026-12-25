"""Compile the calculation lines from 0257 and exercise both sides of each boundary."""
from pathlib import Path
import subprocess
import tempfile
import unittest


class PetClaims(unittest.TestCase):
    def test_attack_cost_and_retrace(self):
        patch = (Path(__file__).parent / 'patches/0257-pet-claims.patch').read_text()
        hp, mp, retrace = [line[1:].split('//')[0] for line in patch.splitlines()
                           if line.startswith('+ ')]

        source = """
#include <assert.h>
#include <stdlib.h>
#define RAND(lo, hi) roll
static int hp_cost(int strdef, const char *buf1) {
    float def;
""" + hp + """
    return strdef - (int)(strdef * def);
}
static int mp_cost(int strdef, const char *buf1) {
    float def;
""" + mp + """
    return strdef - (int)(strdef * def);
}
static int follow(int roll) {
""" + retrace + """
        return 1;
    }
    return 0;
}
int main(void) {
    assert(hp_cost(200, "30") == 140); /* 503, 853 */
    assert(hp_cost(200, "20") == 160); /* 504 */
    assert(hp_cost(200, "10") == 180); /* 505 */
    assert(hp_cost(200, "50") == 100); /* 588 */
    assert(mp_cost(200, "50") == 100); /* 506–508 */
    assert(mp_cost(101, "50") == 51);
    assert(hp_cost(101, "30") == 71);
    assert(hp_cost(200, "0") == 200 && mp_cost(200, "100") == 0);
    int hits = 0;
    for (int roll = 1; roll <= 100; ++roll) hits += follow(roll);
    assert(hits == 80 && follow(80) && !follow(81));
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / 'pet_claims'
            subprocess.run(['cc', '-std=c99', '-Wall', '-Werror', '-x', 'c', '-', '-o', exe],
                           input=source, text=True, check=True)
            subprocess.run([exe], check=True)


if __name__ == '__main__':
    unittest.main()
