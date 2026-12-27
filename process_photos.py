"""White background + softer creases for every photo in my-photos/.
Run:  .venv/Scripts/python process_photos.py [strength 0-1]
Originals are never changed; results go to my-photos/cleaned/."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from rembg import new_session, remove
from scipy.ndimage import binary_dilation, binary_erosion, gaussian_filter, label

SRC = Path(__file__).parent / "my-photos"
OUT = SRC / "cleaned"


def soften_creases(rgb, mask, strength):
    """Flattens gentle, mid-sized light and shadow (creases). Strong edges
    (buttons, stripes, prints) and fine weave are left alone."""
    ycc = np.array(Image.fromarray(rgb).convert("YCbCr"), dtype=np.float32)
    light = ycc[..., 0]
    size = max(rgb.shape[:2]) / 1000
    inside = binary_erosion(mask > 0.9, iterations=3).astype(np.float32)

    def blur(sigma):  # ignores the background so edges don't glow
        return gaussian_filter(light * inside, sigma) / np.maximum(gaussian_filter(inside, sigma), 1e-6)

    crease = blur(2.5 * size) - blur(30 * size)
    gentle = np.exp(-((crease / 38.0) ** 4))
    ycc[..., 0] = np.clip(light - strength * gentle * crease * inside, 0, 255)
    return np.array(Image.fromarray(ycc.astype(np.uint8), "YCbCr").convert("RGB"))


def largest_only(alpha):
    """Drops pillows, feet and scraps of bedsheet: keeps the biggest piece."""
    a = np.array(alpha)
    pieces, count = label(a > 128)
    if count > 1:
        keep = pieces == 1 + np.argmax(np.bincount(pieces.ravel())[1:])
        a = np.where(binary_dilation(keep, iterations=3), a, 0).astype(np.uint8)
    return Image.fromarray(a)


def process(path, session, strength, turn=0):
    photo = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    photo.thumbnail((1200, 1200))
    alpha = largest_only(remove(photo, session=session).getchannel("A"))
    box = alpha.point(lambda a: 255 if a > 40 else 0).getbbox()
    if not box:
        raise ValueError("no item found")
    rgb = soften_creases(np.array(photo), np.array(alpha) / 255.0, strength)
    item = Image.fromarray(rgb).crop(box)
    alpha = alpha.crop(box)
    # turn the item upright (degrees anticlockwise, from my-photos/rotate.json)
    item, alpha = item.rotate(turn, expand=True), alpha.rotate(turn, expand=True)
    # centre on a white 3:4 page with a small margin, like the app's tiles
    width = int(max(item.width, item.height * 3 / 4) * 1.12)
    page = Image.new("RGB", (width, int(width * 4 / 3)), "white")
    page.paste(item, ((page.width - item.width) // 2, (page.height - item.height) // 2), alpha)
    page.thumbnail((800, 800))
    return page


def main():
    strength = float(sys.argv[1]) if len(sys.argv) > 1 else 0.7
    photos = sorted(p for p in SRC.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
    if not photos:
        return print(f"No photos in {SRC}")
    OUT.mkdir(exist_ok=True)
    session = new_session("birefnet-general")
    turns = SRC / "rotate.json"
    turns = json.loads(turns.read_text()) if turns.exists() else {}
    for p in photos:
        try:
            process(p, session, strength, turns.get(p.stem, 0)).save(OUT / f"{p.stem}.jpg", quality=88)
            print("done  ", p.name)
        except Exception as error:  # keep going; report the ones that failed
            print("failed", p.name, "-", error)


if __name__ == "__main__":
    main()
