"""Bake the two anime hairs from reference/Hair+anime.obj into the app's head space.

The reference file holds two heads (male, female) with their hair, one shared
vertex list. Each hair is fitted to the chibi head (skin() in src/sdf/model.js:
an ellipsoid centred at (0, 0.16, -0.04), half sizes 0.97 x 1.05 x 0.94), so it
needs no guessing at run time. The result goes to public/hair/*.obj with only
the hair faces.

Run: .venv/Scripts/python.exe scripts/bake-hair.py
"""
import os

SRC = "reference/Hair+anime.obj"
OUT = "public/hair"

# hair object -> (head object to fit it to, output file, extra objects that belong with it)
JOBS = {
    "haiir-male_Nurbs_-_Guia_de_caminho.007": ("head-male_Plano.003", "anime-boy.obj", []),
    "Hair-female_Nurbs_-_Guia_de_caminho.029": ("Head-female_Plano", "anime-girl.obj", ["fastener_Cilindro"]),
}

# the chibi head (src/sdf/model.js, skin())
HEAD_CENTER = (0.0, 0.16, -0.04)
HEAD_SIZE = (2 * 0.97, 2 * 1.05, 2 * 0.94)
# The chibi face is short, so the hair is lifted a little and pushed back a
# touch: the eyes and the brows must stay clear of the bangs.
LIFT = (0.0, 0.13, -0.03)


def load():
    """Read the OBJ: one shared vertex list, one shared normal list, faces per object."""
    verts, norms, objects = [], [], {}
    cur = None
    with open(SRC, encoding="utf-8", errors="ignore") as f:
        for line in f:
            if line.startswith("o "):
                cur = line[2:].strip()
                objects[cur] = []
            elif line.startswith("v "):
                verts.append(tuple(float(x) for x in line.split()[1:4]))
            elif line.startswith("vn "):
                norms.append(tuple(float(x) for x in line.split()[1:4]))
            elif line.startswith("f ") and cur:
                face = []
                for part in line.split()[1:]:
                    bits = part.split("/")
                    face.append((int(bits[0]), int(bits[2]) if len(bits) > 2 and bits[2] else None))
                objects[cur].append(face)
    return verts, norms, objects


def bbox(points):
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    zs = [p[2] for p in points]
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


def points(verts, objects, names):
    used = sorted({v for n in names for face in objects[n] for v, _ in face})
    return [verts[i - 1] for i in used]


def write(verts, norms, objects, names, s, p, path):
    sx, sy, sz = s
    vmap, nmap = {}, {}
    pl = []
    for name in names:
        for face in objects[name]:
            for vi, ni in face:
                if vi not in vmap:
                    vmap[vi] = len(vmap) + 1
                    x, y, z = verts[vi - 1]
                    pl.append(f"v {sx * x + p[0]:.5f} {sy * y + p[1]:.5f} {sz * z + p[2]:.5f}")
                if ni is not None and ni not in nmap:
                    nmap[ni] = len(nmap) + 1
    nl = [f"vn {norms[i - 1][0]} {norms[i - 1][1]} {norms[i - 1][2]}" for i in sorted(nmap, key=nmap.get)]
    fl = []
    for name in names:
        for face in objects[name]:
            fl.append("f " + " ".join(f"{vmap[vi]}//{nmap[ni]}" if ni is not None else str(vmap[vi]) for vi, ni in face))

    lines = [
        "# Anime hair from reference/Hair+anime.obj, fitted to the chibi head.",
        "# Made by scripts/bake-hair.py: do not edit by hand.",
        *pl,
        *nl,
        "o hair",
        *fl,
    ]
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")

    pts = [(sx * x + p[0], sy * y + p[1], sz * z + p[2]) for (x, y, z) in points(verts, objects, names)]
    (x0, x1), (y0, y1), (z0, z1) = bbox(pts)
    print(f"  hair x={x0:.2f}..{x1:.2f} y={y0:.2f}..{y1:.2f} z={z0:.2f}..{z1:.2f}  faces={len(fl)}  {os.path.getsize(path) / 1024:.0f} KB")
    front = [q for q in pts if q[2] > 0.3]
    back = [q for q in pts if q[2] < -0.3]
    if front and back:
        print(f"  lowest point: front (+z) y={min(q[1] for q in front):.2f}  back (-z) y={min(q[1] for q in back):.2f}")


os.makedirs(OUT, exist_ok=True)
verts, norms, objects = load()
for hair, (head, out, extra) in JOBS.items():
    print(f"{hair} -> {out}")
    (hx0, hx1), (_, hy1), (_, hz1) = bbox(points(verts, objects, [head]))
    # The reference head is a little longer and deeper than the round chibi head,
    # so each axis gets its own scale: the width follows the skull, the height
    # follows the face, and the depth is a middle ground (it keeps the volume at
    # the back without the bangs floating in front of the face).
    sx = HEAD_SIZE[0] / (hx1 - hx0)
    sy = sx * 0.79  # the face is 2.06 tall against the reference 2.95
    sz = sx * 0.88
    px = HEAD_CENTER[0] - sx * (hx0 + hx1) / 2 + LIFT[0]
    py = 1.21 - sy * hy1 + LIFT[1]  # the top of the skull
    pz = 0.90 - sz * hz1 + LIFT[2]  # the front of the face
    print(f"  head w={hx1 - hx0:.2f}  scale x={sx:.3f} y={sy:.3f} z={sz:.3f}  offset=({px:.3f} {py:.3f} {pz:.3f})")
    write(verts, norms, objects, [hair] + extra, (sx, sy, sz), (px, py, pz), os.path.join(OUT, out))
