"""在校验完整后一次启用独立高清包。原版客户端目录不做改动。"""
import hashlib
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HASHES = {
    "hd-8.0.3-1.zip": "dbe1ec47ae0afd7529de0a3aea366d26d0cf4aa3110dfcdfc8476e830155f151",
    "hd-8.0.3-2.zip": "f6518d3f925f44789deacc9fc82d0a798dd20ce1694ada573cd15f2f18a0a6f5",
    "hd-8.0.3-3.zip": "6dea8c1935ac128978fbb53c22cb5deb028b7e30b2ee89e469c760a5feb0cc35"
}
source = Path(sys.argv[1])
target = Path("data/hd-8.0.3")
if target.is_dir():
    print("高清包已安装。")
    sys.exit(0)
files = [source / f"hd-8.0.3-{i}.zip" for i in range(1, 4)]
if not all(p.is_file() for p in files):
    sys.exit("请下载完整的三份高清包。")
for file in files:
    digest = hashlib.sha256()
    with file.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != HASHES[file.name]:
        sys.exit(f"校验失败，请重新下载 {file.name}。")

target.parent.mkdir(exist_ok=True)
with TemporaryDirectory(dir=target.parent) as staging:
    for file in files:
        with ZipFile(file) as z:
            z.extractall(staging)
    Path(staging).rename(target)
print("高清贴图和界面已安装，重新启动游戏后生效。")
