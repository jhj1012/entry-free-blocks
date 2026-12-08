"""크롬 웹 스토어에 올릴 zip 을 만든다.

    python3 scripts/build.py

결과: dist/entry-free-blocks.zip (manifest.json 이 zip 의 맨 위에 있음)
"""
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ['manifest.json', 'LICENSE']
DIRS = ['src', 'icons']


def main():
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
    version = manifest['version']

    # manifest 가 가리키는 파일이 모두 있는지 확인
    needed = list(manifest.get('icons', {}).values())
    for cs in manifest.get('content_scripts', []):
        needed += cs.get('js', []) + cs.get('css', [])
    missing = [p for p in needed if not (ROOT / p).is_file()]
    if missing:
        sys.exit('없는 파일: ' + ', '.join(missing))

    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    out = dist / 'entry-free-blocks.zip'  # 이름 고정: 압축을 풀면 늘 같은 폴더 (버전은 manifest 에)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            z.write(ROOT / name, name)
        for d in DIRS:
            for p in sorted((ROOT / d).rglob('*')):
                if p.is_file() and not p.name.startswith('.'):
                    z.write(p, p.relative_to(ROOT).as_posix())
    with zipfile.ZipFile(out) as z:
        names = z.namelist()
    print(out.relative_to(ROOT), f'({out.stat().st_size} B)')
    for n in names:
        print('  ', n)


if __name__ == '__main__':
    main()
