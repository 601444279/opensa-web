"""在旧高清包旁完整解压、校验增量后，再切换到新目录。"""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import hashlib
import sys

source = Path(sys.argv[1])
target = Path('data/hd-8.0.4')
hashes = ['be906b2debdba62051ab89ecfaefd7b36babee324efcb99835b66f0e3824352d',
          'de94b14f8d79167f979e296b733d74fcfe6856444c09211a0a60627a096cc4c8']
files = [source / f'hd-update-8.0.4-{n}.zip' for n in (1, 2)]
if target.exists() or not any(p.exists() for p in files):
    sys.exit(0)
if not Path('data/hd-8.0.3/ui/manifest.json').is_file():
    sys.exit('请先安装 v8.0.3 高清包。')
print('正在校验和安装高清更新……', flush=True)
with TemporaryDirectory(dir='data') as temp:
    for file, expected in zip(files, hashes):
        if not file.is_file():
            sys.exit('缺少 ' + file.name)
        h = hashlib.sha256()
        with file.open('rb') as f:
            for chunk in iter(lambda: f.read(1048576), b''):
                h.update(chunk)
        if h.hexdigest() != expected:
            sys.exit('校验失败，请重新下载 ' + file.name)
        with ZipFile(file) as z:
            z.extractall(temp)
    Path(temp).rename(target)
