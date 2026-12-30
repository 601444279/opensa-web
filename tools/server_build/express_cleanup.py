"""只移除四个指向失效通用配置的重叠传送点，保留各村工作验收。"""
from pathlib import Path
import re


def apply(data_dir):
    path = Path(data_dir) / 'npc/genout/newbie2.create'
    if not path.is_file():
        return
    def keep(match):
        lines = {line.strip() for line in match[0].splitlines()}
        if (b'enemy=npcgen_warpman|file:sa60/newbie/worksell.conf' in lines
                and lines.intersection({b'floorid=1014', b'floorid=2014', b'floorid=3014', b'floorid=4014'})):
            return b''
        return match[0]
    raw = path.read_bytes()
    fixed = re.sub(rb'(?m)^\{\r?\n[^{}]*^\}', keep, raw)
    if raw != fixed:
        path.write_bytes(fixed)
