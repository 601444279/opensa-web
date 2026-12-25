"""Run the live drop test in an isolated test_session. Weight only already enabled entries."""
from pathlib import Path
import tempfile, subprocess, os, sys, shutil
if __name__ == '__main__' and sys.argv[1:] == ['--startup']:
    p=Path.cwd()
    assert p == Path(os.environ['SA_RUN_DIR'])/'gmsv' and p.parent.name == '_run_test'
    assert os.environ['SA_GAME_PORT'] == '19165' and os.environ['SA_GATEWAY_PORT'] == '5275'
    t=Path(os.environ['SA_BIN_DIR'])
    shutil.copy2(Path(os.environ['QA_DROP_BIN'])/'gmsv', p/'gmsv.next')
    os.replace(p/'gmsv.next',p/'gmsv')
    for name in ('enemy1.txt','encount.txt'):
        path=p/'data'/name
        assert not path.is_symlink() and path.resolve()==path
        shutil.copy2(path,t/name)
        rows=path.read_bytes().splitlines(keepends=True)
        targets={11938,11948,11958,11978,11988,12018,12028,12038,12048,20665}
        groups={500:764,21007:1289,8000:1281,701:869,705:893,706:897}
        seen=set()
        for i,row in enumerate(rows):
            raw=row.rstrip(b'\r\n')
            r=raw.split(b',')
            if len(r)<30 or raw.lstrip().startswith(b'#'):continue
            if name=='enemy1.txt':
                if len(r)<34 or not r[3].isdigit() or int(r[3]) not in (1714,1710,1713,1732,1728,2443,2444,2446,2447,1473,1474):continue
                for j in range(14,24):
                    if r[j].isdigit() and int(r[j]) in targets and int(r[j+10] or 0)>0:
                        seen.add(int(r[j]))
                        r[j+10]=b'1000'
            else:
                if not r[1].isdigit() or int(r[1]) not in groups:continue
                for j in range(10,20):
                    if r[j]==str(groups[int(r[1])]).encode() and int(r[j+10] or 0)>0:
                        seen.add(int(r[1]))
                        r[j+10]=b'1000'
            rows[i]=b','.join(r)+row[len(raw):]
        assert seen==(targets if name=='enemy1.txt' else set(groups)),seen
        path.write_bytes(b''.join(rows))
    os.execv('./gmsv',['./gmsv'])
elif __name__=='__main__':
    assert not os.environ.get('SA_RUN_DIR')
    u=Path.cwd()/'upstream'
    real=Path(os.environ.get('SA_BIN_DIR',u/'_build_mac')).resolve()
    with tempfile.TemporaryDirectory(prefix='refine-fixture-') as temp:
        t=Path(temp)
        shutil.copy2(real/'saac',t/'saac')
        (t/'gmsv').write_text('#!/bin/sh\nexec python3 "$QA_DROP_TEST" --startup\n')
        (t/'gmsv').chmod(0o755)
        print('受控测试，已有普通遇敌组和素材掉落格临时提升权重，退出后恢复。',flush=True)
        try:
            cmd=sys.argv[1:] or ['node','tools/server_build/test_refine_drops_live.mjs','--all']
            sys.exit(subprocess.call(['python3','tools/server_build/test_session.py',*cmd],env=dict(os.environ,SA_BIN_DIR=temp,QA_DROP_BIN=str(real),QA_DROP_TEST=str(Path(__file__).resolve()))))
        finally:
            for name in ('enemy1.txt','encount.txt'):
                if (t/name).is_file():shutil.copy2(t/name,u/'_run_test/gmsv/data'/name)
