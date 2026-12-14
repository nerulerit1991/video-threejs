"""Bake the hair GLB files from reference/ into the app's head space.

Each GLB holds one hair style, built on its own anime head. Each style is fitted
to the chibi head: the width follows the skull, the height is squeezed a little
(the chibi face is short) and the crown sits on the crown of the skull. The
result goes to public/hair/*.obj (geometry only: the app paints the hair with
the colour swatch).

Run: .venv/Scripts/python.exe scripts/bake-hair-glb.py
"""
import glob
import os
import re

import numpy as np
import trimesh

OUT = "public/hair"

# The chibi head (src/sdf/model.js, skin()): ellipsoid at (0, 0.16, -0.04),
# half sizes 0.97 x 1.05 x 0.94, so the crown is near y = 1.21.
CROWN_Y = 1.23
# Width of the hair over the head (the skull is 1.94 wide).
HAIR_WIDTH = 2.08
# The chibi face is short: the hair height is squeezed to match.
SQUASH_Y = 0.79
SQUASH_Z = 0.88
HEAD_CENTER_Z = 0.04
# The chibi head itself: centre and half sizes. Hair that ends up inside it is
# pushed out to its surface plus this margin, so the skin never shows through.
HEAD_CENTER = (0.0, 0.16, -0.04)
HEAD_SIZE = (0.97, 1.05, 0.94)
SHELL = 1.10
# How much longer the back of the hair becomes (1.6 = 60% longer at the nape).
BACK_STRETCH = 0.6
# A hair coloured layer over the back of the skull, under the hair. It fills the
# gaps that some hair styles leave (the chibi skull is wider than the head the
# hair was built for). It sits just above the skin and under the hair.
PATCH = 1.06
PATCH_PHI = 1.0  # keep the face free (radians from the front)
PATCH_THETA = (0.10, 2.55)  # from the crown down to the neck
# The hair may not hang lower than this (head space). The head sits about 1.6
# above the floor and the head group is scaled 0.9, so this keeps the tips a
# little above the ground.
MIN_Y = -1.7


# GLB file -> hair cut name (the same name as in src/sdf/haircuts.js).
CUTS = {
    "anime_style_short_hair.glb": "short-fringe",
    "girl_hair.glb": "long-straight",
    "girls_hair (1).glb": "short-bob",
    "girls_hair.glb": "bob-long-back",
    "hair (1).glb": "thin-cap",
    "hair (10).glb": "bob-10",
    "hair (11).glb": "pixie",
    "hair (12).glb": "bob-12",
    "hair (13).glb": "rounded-bob",
    "hair (14).glb": "neat-bob",
    "hair (15).glb": "soft-bob",
    "hair (2).glb": "parted-fringe",
    "hair (3).glb": "long-bob",
    "hair (4).glb": "long-tails",
    "hair (5).glb": "wavy-short",
    "hair (6).glb": "straight-bob",
    "hair (7).glb": "twin-tails",
    "hair (8).glb": "short-crop",
    "hair (9).glb": "layered-short",
    "hair.glb": "classic-bob",
    "kokona_hair_yandere_simulator.glb": "updo-pins",
    "senpai__taro_yamada_hair.glb": "boyish-short",
}


def slug(name):
    if name in CUTS:
        return CUTS[name]
    base = os.path.splitext(os.path.basename(name))[0]
    base = base.replace("(", " ").replace(")", " ")
    base = re.sub(r"\s+", "-", base.strip().lower())
    return base.replace("_", "-")


def fit(vertices):
    """Scale and move one hair, so it sits on the chibi head."""
    lo, hi = vertices.min(axis=0), vertices.max(axis=0)
    width = hi[0] - lo[0]
    if width < 1e-6:
        return None
    sx = HAIR_WIDTH / width
    sy = sx * SQUASH_Y
    sz = sx * SQUASH_Z
    # x: centred on the head
    x = sx * (vertices[:, 0] - (lo[0] + hi[0]) / 2)
    # y: the crown of the hair goes to the crown of the chibi head
    y = CROWN_Y + sy * (vertices[:, 1] - hi[1])
    # z: the middle of the hair goes around the middle of the head
    z = HEAD_CENTER_Z + sz * (vertices[:, 2] - (lo[2] + hi[2]) / 2)
    # The chibi head is round and big: pull the back of the hair down over the
    # nape, so no skull shows under it.
    back = np.clip((-z + 0.05) / 0.9, 0.0, 1.0)
    y = CROWN_Y - (CROWN_Y - y) * (1.0 + BACK_STRETCH * back)
    # Very long hair would reach through the floor: squeeze it to the limit.
    low = y.min()
    if low < MIN_Y:
        y = CROWN_Y - (CROWN_Y - y) * ((CROWN_Y - MIN_Y) / (CROWN_Y - low))
    p = np.stack([x, y, z], axis=1)
    return push_out(p)


def push_out(points):
    """Move every point that lies inside the skull out to the skull plus a margin."""
    c = np.array(HEAD_CENTER)
    size = np.array(HEAD_SIZE)
    rel = (points - c) / size
    k = np.linalg.norm(rel, axis=1)
    inside = k < SHELL
    if not inside.any():
        return points
    scale = np.ones_like(k)
    scale[inside] = SHELL / np.maximum(k[inside], 1e-6)
    return c + (points - c) * scale[:, None]


def back_patch():
    """A shell over the back of the skull, just outside the skin."""
    theta0, theta1 = PATCH_THETA
    nt, np_ = 30, 48
    verts, rows = [], []
    for it in range(nt + 1):
        th = theta0 + (theta1 - theta0) * it / nt
        row = []
        for ip in range(np_ + 1):
            ph = PATCH_PHI + (2 * np.pi - 2 * PATCH_PHI) * ip / np_
            d = (np.sin(th) * np.sin(ph), np.cos(th), np.sin(th) * np.cos(ph))
            row.append(len(verts))
            verts.append(
                (
                    HEAD_CENTER[0] + HEAD_SIZE[0] * PATCH * d[0],
                    HEAD_CENTER[1] + HEAD_SIZE[1] * PATCH * d[1],
                    HEAD_CENTER[2] + HEAD_SIZE[2] * PATCH * d[2],
                )
            )
        rows.append(row)
    faces = []
    for r in range(1, len(rows)):
        for c in range(len(rows[r]) - 1):
            a, b = rows[r - 1][c], rows[r - 1][c + 1]
            d, e = rows[r][c], rows[r][c + 1]
            faces.append((a, d, b))
            faces.append((b, d, e))
    return trimesh.Trimesh(vertices=verts, faces=faces, process=False)


def write_obj(path, mesh, name):
    lines = [
        f"# Hair from reference/{name}, fitted to the chibi head.",
        "# Made by scripts/bake-hair-glb.py: do not edit by hand.",
        "o hair",
    ]
    lines += [f"v {p[0]:.5f} {p[1]:.5f} {p[2]:.5f}" for p in mesh.vertices]
    lines += [f"vn {q[0]:.4f} {q[1]:.4f} {q[2]:.4f}" for q in mesh.vertex_normals]
    lines += [f"f {a + 1}//{a + 1} {b + 1}//{b + 1} {c + 1}//{c + 1}" for a, b, c in mesh.faces]
    with open(path, "w", encoding="utf-8", newline="\n") as out:
        out.write("\n".join(lines) + "\n")


def main():
    os.makedirs(OUT, exist_ok=True)
    for path in sorted(glob.glob("reference/*.glb")):
        name = os.path.basename(path)
        # force="mesh" applies the node transforms (the raw geometry inside
        # some files is Z-up); without them the hair is in the wrong space.
        mesh = trimesh.load(path, force="mesh")
        if not len(mesh.faces):
            print(f"{name:42s} skipped: no faces")
            continue
        moved = fit(np.array(mesh.vertices))
        if moved is None:
            print(f"{name:42s} skipped: empty bounds")
            continue
        mesh.vertices = moved
        patch = back_patch()
        patch.fix_normals()
        mesh = trimesh.util.concatenate([mesh, patch])
        out = os.path.join(OUT, slug(name) + ".obj")
        write_obj(out, mesh, name)
        lo, hi = moved.min(axis=0), moved.max(axis=0)
        print(
            f"{name:42s} -> {os.path.basename(out):28s} faces={len(mesh.faces):6d} "
            f"y={lo[1]:5.2f}..{hi[1]:5.2f} x={lo[0]:5.2f}..{hi[0]:5.2f} z={lo[2]:5.2f}..{hi[2]:5.2f}"
        )


if __name__ == "__main__":
    main()
