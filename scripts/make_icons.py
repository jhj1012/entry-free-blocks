"""아이콘 PNG(16/32/48/128)를 만든다: python3 scripts/make_icons.py (Pillow 필요)"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
S = 512  # 크게 그린 뒤 줄인다


def draw():
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 배경: 둥근 사각형
    d.rounded_rectangle((16, 16, S - 16, S - 16), radius=96, fill=(79, 128, 255, 255))
    # 컨테이너 블록 (하드웨어 블록 색)
    d.rounded_rectangle((56, 150, S - 56, 362), radius=40, fill=(0, 178, 170, 255))
    # 이음새 홈
    d.polygon([(120, 150), (150, 178), (210, 178), (240, 150)], fill=(79, 128, 255, 255))
    # 칸 1: 보라색 명령 블록이 들어 있음
    d.rounded_rectangle((92, 196, 300, 316), radius=30, fill=(201, 84, 255, 255))
    d.rounded_rectangle((92, 196, 300, 316), radius=30, outline=(255, 255, 255, 255), width=10)
    # 칸 2, 3: 빈 칸
    for cx in (350, 418):
        d.ellipse((cx - 30, 226, cx + 30, 286), fill=(255, 210, 92, 255))
    return im


def main():
    big = draw()
    out = ROOT / 'icons'
    out.mkdir(exist_ok=True)
    for size in (16, 32, 48):
        big.resize((size, size), Image.LANCZOS).save(out / f'icon{size}.png')
    # 웹 스토어 권장: 128 px 안에 96 px 그림 + 사방 16 px 투명 여백
    padded = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    padded.paste(big.resize((96, 96), Image.LANCZOS), (16, 16))
    padded.save(out / 'icon128.png')
    print('icons ->', out)


if __name__ == '__main__':
    main()
