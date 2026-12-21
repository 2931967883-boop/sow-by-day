# -*- coding: utf-8 -*-
"""把 game.js 内联进 template.html → 生成单文件 index.html。"""
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
template = open(os.path.join(HERE, 'template.html'), encoding='utf-8').read()
game = open(os.path.join(HERE, 'game.js'), encoding='utf-8').read()

if '/*__GAME__*/' not in template:
    print('模板缺少占位符')
    sys.exit(1)

out = template.replace('/*__GAME__*/', game)

scripts = re.findall(r'<script>(.*?)</script>', out, re.S)
check_path = os.path.join(HERE, '.ui_check.js')
open(check_path, 'w', encoding='utf-8').write(scripts[-1] if scripts else '')

node = r'C:\Users\29319\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
if os.path.exists(node):
    r = subprocess.run([node, '--check', check_path], capture_output=True, text=True)
    if r.returncode != 0:
        print('语法错误：')
        print(r.stderr)
        sys.exit(1)
    print('语法检查通过')
os.remove(check_path)

open(os.path.join(HERE, 'index.html'), 'w', encoding='utf-8').write(out)
print('index.html 生成完毕，大小', len(out), '字节')
