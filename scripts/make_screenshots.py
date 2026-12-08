"""스토어 스크린샷(1280x800) 만들기: 편집기 캡처(1440x709)에 설명 띠를 붙인다.

    python3 scripts/make_screenshots.py   (store/raw-*.jpg -> store/screenshot-*.png)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
CAPTIONS = {
    1: ('컨테이너 칸에 명령 블록을 넣으세요', '오른쪽 위 패널에서 치즈 스틱·로보킷 컨테이너를 바로 놓을 수 있어요'),
    2: ('명령 블록을 끌어다 칸에 놓기', '블록 메뉴에서, 보드에서, 칸에서 칸으로. 되돌리기도 됩니다'),
}
W, H, BAND = 1280, 800, 100


def compose(n):
    raw = Image.open(ROOT / 'store' / f'raw-{n}.jpg').convert('RGB')
    # 무대 왼쪽 일부를 빼고 1280 x 700 만큼 자른다
    crop = raw.crop((160, 0, 160 + W, H - BAND))
    out = Image.new('RGB', (W, H), (31, 42, 68))
    out.paste(crop, (0, BAND))
    d = ImageDraw.Draw(out)
    title, sub = CAPTIONS[n]
    d.text((40, 14), title, font=ImageFont.truetype(FONT, 38), fill='white')
    d.text((42, 62), sub, font=ImageFont.truetype(FONT, 22), fill=(190, 205, 235))
    path = ROOT / 'store' / f'screenshot-{n}.png'
    out.save(path)
    print(path.relative_to(ROOT), out.size)


if __name__ == '__main__':
    for n in CAPTIONS:
        compose(n)
