"""Draw a contact sheet of the baked hairs, to check the fit by eye.

Run: .venv/Scripts/python.exe scripts/preview-hair.py
Writes hair-preview.png in the system temp folder.
"""
import glob
import math
import os
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

TILE = 320
COLS = 4
LABEL = 24
# World box of one tile: the head and the hair around it.
X0, X1 = -3.6, 3.6
Y0, Y1 = -5.0, 2.4
HEAD = (0.0, 0.16, 0.97, 1.05)  # cx, cy, rx, ry


def read_obj(path):
    verts, faces = [], []
    with open(path, encoding="utf-8", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                verts.append(tuple(float(v) for v in line.split()[1:4]))
            elif line.startswith("f "):
                idx = [int(part.split("/")[0]) - 1 for part in line.split()[1:]]
                for i in range(1, len(idx) - 1):
                    faces.append((idx[0], idx[i], idx[i + 1]))
    return verts, faces


BACK = "back" in sys.argv


def main():
    files = sorted(glob.glob("public/hair/*.obj"))
    scale = TILE / (X1 - X0)
    font = ImageFont.load_default(size=14)
    rows = (len(files) + COLS - 1) // COLS
    sheet = Image.new("RGB", (COLS * TILE, rows * (TILE + LABEL)), (250, 248, 246))
    draw = ImageDraw.Draw(sheet)
    light = (0.35, 0.75, -0.55)

    for i, path in enumerate(files):
        cx, cy = (i % COLS) * TILE, (i // COLS) * (TILE + LABEL)

        def px(x, y):
            return (cx + (x - X0) * scale, cy + (Y1 - y) * scale)

        # head as a flat ellipse, so the hair has something to sit on
        hx, hy = px(HEAD[0], HEAD[1])
        draw.ellipse(
            [hx - HEAD[2] * scale, hy - HEAD[3] * scale, hx + HEAD[2] * scale, hy + HEAD[3] * scale],
            fill=(242, 208, 188),
            outline=(205, 175, 160),
        )

        verts, faces = read_obj(path)
        if BACK:
            # look at the back of the head
            verts = [(-x, y, -z) for (x, y, z) in verts]
        tris = []
        for a, b, c in faces:
            pa, pb, pc = verts[a], verts[b], verts[c]
            ux, uy, uz = pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]
            vx, vy, vz = pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]
            nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1
            shade = abs((nx * light[0] + ny * light[1] + nz * light[2]) / length)
            color = (int(55 + 165 * shade), int(38 + 120 * shade), int(42 + 100 * shade))
            depth = pa[2] + pb[2] + pc[2]
            tris.append((depth, (px(pa[0], pa[1]), px(pb[0], pb[1]), px(pc[0], pc[1])), color))
        tris.sort(key=lambda t: t[0])
        for _, poly, color in tris:
            draw.polygon(poly, fill=color)

        draw.text(
            (cx + 4, cy + TILE + 4), os.path.basename(path)[:-4], fill=(30, 30, 30), font=font
        )

    out = os.path.join(tempfile.gettempdir(), "hair-back-preview.png" if BACK else "hair-preview.png")
    sheet.save(out)
    print(out, sheet.size)


if __name__ == "__main__":
    main()
