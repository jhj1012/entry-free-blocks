"""스토어 스크린샷(1280x800) 만들기: 편집기 캡처(1440x709)에 설명 띠를 붙인다.

    python3 scripts/make_screenshots.py   (store/raw-*.jpg -> store/screenshot-*.png)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
CAPTIONS = {
    1: ('명령 블록을 값 칸에 끌어다 놓기', '블록 메뉴에서, 보드에서, 칸에서 칸으로. 되돌리기도 됩니다'),
    2: ('엔트리의 숨은 블록 꺼내 쓰기', '각 분류 끝에 숨은 블록과 옛 블록이 생기고, 마우스를 올리면 설명이 나옵니다'),
    3: ('하드웨어 없이 하드웨어 블록 쓰기', "하드웨어 분류의 '장치 없이 블록 고르기'에서 장치를 고르세요"),
}
W, H, BAND = 1280, 800, 100


def compose(n):
    raw = Image.open(ROOT / 'store' / f'raw-{n}.jpg').convert('RGB')
    # 높이를 700 에 맞춰 줄인 뒤, 왼쪽(무대 쪽)을 잘라 1280 x 700 을 만든다
    h = H - BAND
    scaled = raw.resize((round(raw.width * h / raw.height), h), Image.LANCZOS)
    left = max(0, scaled.width - W)
    crop = scaled.crop((left, 0, left + W, h))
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
