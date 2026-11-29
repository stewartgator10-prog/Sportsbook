# Bad Beat Club — procedural character generator for Blender (4.x).
#
#   blender -b -P art/characters.py -- --out public/avatars [--chars goat,shark] [--poses idle,cheer] [--size 384]
#
# Builds goofy, toy-like anthropomorphic mascots from primitives and renders each
# in four expressions (idle, cheer, ouch, sleep) with a transparent background.
import argparse
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Quaternion, Vector

# ───────────────────────────── character specs ─────────────────────────────

CHARACTERS = {
    'goat':    dict(name='Gus',      fur='#E9DFCF', muzzle='#F7D9C8', jersey='#2E6BFF', shoe='#FF4D3D', number='1',
                    ears='floppy', extra=['horns', 'beard'], snout='muzzle', ear_color='#E3CFB2'),
    'shark':   dict(name='Chompers', fur='#5F8DB8', muzzle='#F2F6FA', jersey='#FF5A3C', shoe='#FFD23F', number='8',
                    ears='none', extra=['fin'], snout='shark'),
    'bear':    dict(name='Bruno',    fur='#9A6239', muzzle='#E7C39A', jersey='#21C46B', shoe='#2E6BFF', number='4',
                    ears='round', extra=[], snout='muzzle', nose='#3B2416'),
    'goose':   dict(name='Ace',        fur='#F7F4EC', body_fur='#6B4430', muzzle='#F7F4EC', jersey='#E8413A', shoe='#7B4DFF',
                    number='7', ears='none', extra=['crest'], snout='beak'),
    'tiger':   dict(name='Tig',      fur='#FF8A2B', muzzle='#FFF3E2', jersey='#7B4DFF', shoe='#21C46B', number='3',
                    ears='pointy', extra=['stripes'], snout='muzzle', nose='#E8506B'),
    'frog':    dict(name='Hopper',   fur='#67C93A', muzzle='#E2F4B4', jersey='#FF6FB5', shoe='#FFC21A', number='5',
                    ears='none', extra=['frog_eyes'], snout='frog'),
    'pig':     dict(name='Hambone',  fur='#FFAFBF', muzzle='#FF8FA6', jersey='#16B3C8', shoe='#FF5A3C', number='9',
                    ears='pig', extra=[], snout='pig'),
    'raccoon': dict(name='Bandit',   fur='#8E929E', muzzle='#F1EEE8', jersey='#FFB547', shoe='#E8506B', number='0',
                    ears='pointy', extra=['mask'], snout='muzzle', nose='#1E1E24'),
}
POSES = ['idle', 'cheer', 'ouch', 'sleep']

INK = '#1A1426'

# ───────────────────────────── helpers ─────────────────────────────

def hex_rgba(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


_MATS = {}


def mat(color, rough=0.42, coat=0.35, sss=0.0, emit=0.0):
    key = (color, rough, coat, sss, emit)
    if key in _MATS:
        return _MATS[key]
    m = bpy.data.materials.new(f'm_{color}_{rough}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hex_rgba(color)
    b.inputs['Roughness'].default_value = rough
    for name in ('Coat Weight', 'Clearcoat'):
        if name in b.inputs:
            b.inputs[name].default_value = coat
            break
    for name in ('Subsurface Weight', 'Subsurface'):
        if name in b.inputs and sss:
            b.inputs[name].default_value = sss
            break
    if emit and 'Emission Strength' in b.inputs:
        b.inputs['Emission Color'].default_value = hex_rgba(color)
        b.inputs['Emission Strength'].default_value = emit
    _MATS[key] = m
    return m


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def finish(obj, material, parent=None):
    obj.data.materials.append(material)
    smooth(obj)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def sphere(loc, scale, material, parent=None, rot=(0, 0, 0), segs=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=segs // 2, radius=1, location=loc)
    o = bpy.context.object
    o.scale = scale
    o.rotation_euler = Euler(rot)
    return finish(o, material, parent)


def cone(loc, r1, r2, depth, material, rot=(0, 0, 0), parent=None, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=r1, radius2=r2, depth=depth, location=loc)
    o = bpy.context.object
    o.rotation_euler = Euler(rot)
    o.scale = scale
    bev = o.modifiers.new('bevel', 'BEVEL')
    bev.width = min(r1, depth) * 0.25
    bev.segments = 4
    return finish(o, material, parent)


def cylinder(loc, r, depth, material, rot=(0, 0, 0), parent=None, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=depth, location=loc)
    o = bpy.context.object
    o.rotation_euler = Euler(rot)
    o.scale = scale
    bev = o.modifiers.new('bevel', 'BEVEL')
    bev.width = min(r, depth) * 0.3
    bev.segments = 4
    return finish(o, material, parent)


def limb(p1, p2, radius, material, parent=None):
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    mid = (p1 + p2) / 2
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=mid)
    o = bpy.context.object
    o.scale = (radius, radius, d.length / 2 + radius * 0.6)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return finish(o, material, parent)


def arc(loc, major, minor, material, keep='lower', rot=(math.pi / 2, 0, 0), parent=None, span=1.0):
    """Half (or partial) torus: a smile, a closed eye, a brow."""
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=64,
                                     minor_segments=16, location=(0, 0, 0))
    o = bpy.context.object
    bm = bmesh.new()
    bm.from_mesh(o.data)
    cut = []
    for v in bm.verts:
        ang = math.atan2(v.co.y, v.co.x)  # torus lies in XY before rotation
        limit = math.pi / 2 * span
        lower = -math.pi / 2 - limit <= ang <= -math.pi / 2 + limit
        upper = math.pi / 2 - limit <= ang <= math.pi / 2 + limit
        if (keep == 'lower' and not lower) or (keep == 'upper' and not upper):
            cut.append(v)
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    o.location = loc
    o.rotation_euler = Euler(rot)
    return finish(o, material, parent)


def on_head(center, radii, az, el, out=0.0):
    """Point on the head ellipsoid. az=0 faces the camera (-Y), +az to the character's left (screen right)."""
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    return Vector((center[0] + d.x * (radii[0] + out), center[1] + d.y * (radii[1] + out), center[2] + d.z * (radii[2] + out)))


def decal(hc, hr, az, el, sx, sz, material, parent=None, spin=0.0, out=-0.012):
    """A thin patch lying on the head surface (stripes, masks, spots)."""
    p = on_head(hc, hr, az, el, out)
    n = Vector(((p.x - hc[0]) / hr[0] ** 2, (p.y - hc[1]) / hr[1] ** 2, (p.z - hc[2]) / hr[2] ** 2)).normalized()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=p)
    o = bpy.context.object
    o.scale = (sx, 0.05, sz)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, -1, 0)).rotation_difference(n) @ Quaternion((0, 1, 0), spin)
    return finish(o, material, parent)


def text(body, loc, size, material, parent=None):
    bpy.ops.object.text_add(location=loc, rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object
    o.data.body = body
    o.data.size = size
    o.data.extrude = 0.02
    o.data.bevel_depth = 0.008
    o.data.align_x = 'CENTER'
    o.data.align_y = 'CENTER'
    o.data.materials.append(material)
    if parent:
        o.parent = parent
        o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

# ───────────────────────────── scene ─────────────────────────────

def reset_scene(size):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.max_bounces = 6
    scene.render.filter_size = 1.2
    scene.render.film_transparent = True
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Punchy'
    except TypeError:
        pass
    scene.view_settings.exposure = 0.35

    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = hex_rgba('#C9C2E8')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.55

    def area(loc, energy, size_, color='#FFFFFF'):
        bpy.ops.object.light_add(type='AREA', location=loc)
        l = bpy.context.object
        l.data.energy = energy
        l.data.size = size_
        l.data.color = hex_rgba(color)[:3]
        direction = Vector((0, 0, 1.4)) - Vector(loc)
        l.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    area((-4.0, -5.5, 5.5), 700, 4.0, '#FFF1E0')   # key, warm
    area((5.0, -4.0, 2.5), 260, 5.0, '#D8E2FF')    # fill, cool
    area((0.5, 5.0, 4.5), 900, 3.0, '#FFFFFF')     # rim

    bpy.ops.object.camera_add(location=(1.45, -7.7, 2.75))
    cam = bpy.context.object
    cam.data.lens = 62
    target = Vector((0, 0, 1.9))
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam

# ───────────────────────────── builder ─────────────────────────────

POSE = {
    #          head (pitch, roll), hands L/R                         , hop
    'idle':  dict(head=(0.04, 0.06), hands=((-0.86, -0.18, 0.72), (0.86, -0.18, 0.72)), hop=0.0),
    'cheer': dict(head=(-0.12, -0.05), hands=((-1.50, -0.40, 2.05), (1.50, -0.40, 2.05)), hop=0.12),
    'ouch':  dict(head=(0.10, 0.30), hands=((-1.42, -0.42, 1.82), (1.38, -0.45, 1.62)), hop=0.0),
    'sleep': dict(head=(0.30, -0.34), hands=((-0.60, -0.34, 0.66), (0.62, -0.34, 0.66)), hop=-0.02),
}


def build(spec, pose):
    P = POSE[pose]
    fur = mat(spec['fur'], rough=0.5, coat=0.2, sss=0.05)
    body_fur = mat(spec.get('body_fur', spec['fur']), rough=0.5, coat=0.2, sss=0.05)
    muzzle = mat(spec['muzzle'], rough=0.5, coat=0.2)
    jersey = mat(spec['jersey'], rough=0.55, coat=0.1)
    shoe = mat(spec['shoe'], rough=0.3, coat=0.6)
    white = mat('#FFFFFF', rough=0.35, coat=0.4)
    sole = mat('#F4F1EA', rough=0.6)
    ink = mat(INK, rough=0.25, coat=0.6)
    mouth_m = mat('#5A1A2A', rough=0.4)
    tongue = mat('#FF7A8A', rough=0.4)
    tooth = mat('#FFFFFF', rough=0.3)

    hop = P['hop']
    bpy.ops.object.empty_add(location=(0, 0, hop))
    root = bpy.context.object

    # ── body ──
    sphere((0, 0, 0.98 + hop), (0.64, 0.56, 0.66), jersey, root)
    sphere((0, 0, 1.22 + hop), (0.62, 0.54, 0.40), jersey, root)          # jersey shoulders
    text(spec['number'], (0, -0.585, 1.06 + hop), 0.42, white, root)

    # ── legs + sneakers ──
    for s in (-1, 1):
        limb((0.26 * s, 0, 0.56 + hop), (0.30 * s, -0.04, 0.22 + hop), 0.14, body_fur, root)
        sphere((0.31 * s, -0.16, 0.13 + hop), (0.23, 0.34, 0.15), shoe, root)
        sphere((0.31 * s, -0.17, 0.05 + hop), (0.25, 0.36, 0.07), sole, root)
        sphere((0.31 * s, -0.42, 0.17 + hop), (0.12, 0.08, 0.06), white, root)  # toe cap

    # ── arms + gloves ──
    for s, hand in ((-1, P['hands'][0]), (1, P['hands'][1])):
        shoulder = (0.56 * s, -0.02, 1.26 + hop)
        h = (hand[0], hand[1], hand[2] + hop)
        limb(shoulder, h, 0.12, body_fur, root)
        sphere(h, (0.19, 0.17, 0.19), white, root)
        sphere((h[0] + 0.02 * s, h[1] - 0.03, h[2] - 0.13), (0.15, 0.13, 0.07), white, root)  # glove cuff

    # ── head rig ──
    neck = Vector((0, 0, 1.48 + hop))
    bpy.ops.object.empty_add(location=neck)
    head = bpy.context.object
    head.parent = root
    head.matrix_parent_inverse = root.matrix_world.inverted()

    hc = (0, 0, 2.28 + hop)
    hr = (1.08, 0.96, 0.98)
    sphere(hc, hr, fur, head)

    # snout / muzzle and the mouth anchor
    snout = spec['snout']
    if snout in ('muzzle', 'pig'):
        mc = (0, -0.70, 1.98 + hop)
        sphere(mc, (0.56, 0.42, 0.36), muzzle if snout == 'muzzle' else fur, head)
        mouth_at = Vector((0, -1.07, 1.90 + hop))
    elif snout == 'shark':
        sphere((0, -0.38, 1.98 + hop), (0.92, 0.66, 0.52), muzzle, head)
        mouth_at = Vector((0, -1.02, 1.96 + hop))
    elif snout == 'frog':
        sphere((0, -0.42, 1.96 + hop), (0.86, 0.60, 0.46), muzzle, head)
        mouth_at = Vector((0, -1.01, 2.02 + hop))
    else:  # beak
        mouth_at = Vector((0, -1.05, 2.02 + hop))

    # mouth by expression
    if snout == 'beak':
        beak = mat('#FFA51F', rough=0.3, coat=0.6)
        opn = {'idle': 0.12, 'cheer': 0.55, 'ouch': 0.4, 'sleep': 0.02}[pose]
        cone((0, -1.18, 2.12 + hop), 0.30, 0.02, 0.62, beak, rot=(math.pi / 2 + 0.45, 0, 0), parent=head, scale=(1.25, 1, 0.75))
        cone((0, -1.06, 1.94 + hop), 0.22, 0.02, 0.44, beak, rot=(math.pi / 2 - opn, 0, 0), parent=head, scale=(1.15, 1, 0.6))
        if pose in ('cheer', 'ouch'):
            sphere((0, -1.0, 2.0 + hop), (0.16, 0.06, 0.08), mouth_m, head)
    else:
        wide = 1.75 if snout == 'frog' else 1.55 if snout == 'shark' else 1.0
        if pose == 'idle' and snout == 'shark':
            sphere(mouth_at + Vector((0, 0.04, -0.02)), (0.42, 0.10, 0.15), mouth_m, head)
            for i in range(-3, 4):
                cone(mouth_at + Vector((i * 0.105, -0.07, 0.07)), 0.05, 0.0, 0.12, tooth, rot=(math.pi, 0, 0), parent=head)
        elif pose == 'idle':
            arc(mouth_at, 0.24 * wide, 0.045, ink, 'lower', parent=head, span=0.66)
        elif pose == 'cheer':
            sphere(mouth_at + Vector((0, 0.03, -0.04)), (0.25 * wide, 0.10, 0.17), mouth_m, head)
            sphere(mouth_at + Vector((0, -0.02, -0.12)), (0.14 * wide, 0.07, 0.07), tongue, head)
            if snout == 'shark':
                for i in range(-3, 4):
                    cone(mouth_at + Vector((i * 0.09, -0.06, 0.09)), 0.045, 0.0, 0.10, tooth, rot=(math.pi, 0, 0), parent=head)
        elif pose == 'ouch':
            sphere(mouth_at + Vector((0.05, 0.02, -0.04)), (0.11, 0.07, 0.14), mouth_m, head)
        else:
            arc(mouth_at + Vector((0, 0, 0.02)), 0.09, 0.03, ink, 'lower', parent=head, span=0.5)

    # nose
    if snout == 'muzzle':
        sphere((0, -1.10, 2.10 + hop), (0.17, 0.11, 0.12), mat(spec.get('nose', '#3B2416'), rough=0.2, coat=0.8), head)
    elif snout == 'pig':
        cylinder((0, -1.10, 2.06 + hop), 0.30, 0.16, mat(spec['muzzle'], rough=0.4, coat=0.4), rot=(math.pi / 2, 0, 0), parent=head, scale=(1.15, 0.85, 1))
        for s in (-1, 1):
            sphere((0.11 * s, -1.19, 2.06 + hop), (0.055, 0.03, 0.08), mat('#B4506A'), head)

    # eyes
    eye_center = hc
    if 'frog_eyes' in spec['extra']:
        eye_el, eye_az, eye_size = 0.62, 0.42, 1.15
        for s in (-1, 1):
            sphere(on_head(hc, hr, eye_az * s, eye_el, -0.1), (0.38, 0.34, 0.36), fur, head)
    else:
        eye_el, eye_az, eye_size = 0.22, 0.35, 1.22
    for s in (-1, 1):
        base = on_head(eye_center, hr, eye_az * s, eye_el, 0.0 if 'frog_eyes' not in spec['extra'] else 0.12)
        if pose in ('idle', 'ouch'):
            ex, ez = (0.24 * eye_size, 0.32 * eye_size) if pose != 'ouch' else (0.22 * eye_size, 0.26 * eye_size)
            sphere(base + Vector((0, 0.06, 0)), (ex, 0.14, ez), white, head)
            if pose == 'ouch':
                # dizzy: pupils pushed to opposite corners
                pd = Vector((0.07 * s, -0.11, 0.06 * s))
                sphere(base + pd, (0.10 * eye_size, 0.06, 0.12 * eye_size), ink, head)
            else:
                pd = Vector((-0.02 * s + 0.03, -0.11, -0.02))
                sphere(base + pd, (0.115 * eye_size, 0.06, 0.15 * eye_size), ink, head)
                sphere(base + pd + Vector((-0.04, -0.05, 0.07)), (0.035, 0.02, 0.035), white, head)
        elif pose == 'cheer':
            arc(base + Vector((0, -0.08, -0.02)), 0.15 * eye_size, 0.035, ink, 'upper', parent=head, span=0.75)
        else:  # sleep
            arc(base + Vector((0, -0.08, 0.02)), 0.15 * eye_size, 0.032, ink, 'lower', parent=head, span=0.7)

    # brows
    if 'frog_eyes' not in spec['extra']:
        for s in (-1, 1):
            b = on_head(eye_center, hr, eye_az * s, eye_el + 0.36, 0.0)
            tilt = {'idle': 0.12, 'cheer': -0.2, 'ouch': -0.55, 'sleep': 0.25}[pose]
            limb(b + Vector((-0.11 * s, 0.0, -tilt * 0.08 * s * s)), b + Vector((0.11 * s, 0.0, tilt * 0.08)), 0.032, ink, head)

    # blush on cheer/ouch
    if pose in ('cheer', 'ouch') and snout != 'beak':
        for s in (-1, 1):
            sphere(on_head(hc, hr, 0.62 * s, -0.12, -0.02), (0.15, 0.05, 0.09), mat('#FF7A9C', rough=0.6, emit=0.15), head)

    # ── ears / extras ──
    ears = spec['ears']
    ear_m = mat(spec.get('ear_color', spec['fur']), rough=0.5, coat=0.2)
    inner = mat('#FFB3C1', rough=0.6)
    if ears == 'round':
        for s in (-1, 1):
            p = on_head(hc, hr, 0.95 * s, 0.75, -0.05)
            sphere(p, (0.32, 0.18, 0.32), fur, head)
            sphere(p + Vector((0, -0.08, 0)), (0.18, 0.08, 0.18), muzzle, head)
    elif ears == 'pointy':
        for s in (-1, 1):
            p = on_head(hc, hr, 0.85 * s, 0.78, -0.08)
            cone(p + Vector((0, 0, 0.12)), 0.30, 0.03, 0.62, ear_m, rot=(0.05, 0.42 * s, 0), parent=head, scale=(1, 0.55, 1))
            cone(p + Vector((0, -0.09, 0.10)), 0.16, 0.02, 0.4, inner, rot=(0.05, 0.42 * s, 0), parent=head, scale=(1, 0.4, 1))
    elif ears == 'floppy':
        for s in (-1, 1):
            p = on_head(hc, hr, 1.30 * s, 0.30, -0.06)
            sphere(p + Vector((0.12 * s, -0.02, -0.22)), (0.32, 0.12, 0.15), ear_m, head, rot=(0, -1.05 * s, 0))
    elif ears == 'pig':
        for s in (-1, 1):
            p = on_head(hc, hr, 0.62 * s, 0.80, -0.04)
            cone(p + Vector((0.05 * s, -0.08, 0.12)), 0.32, 0.03, 0.55, fur, rot=(-1.0, 0.45 * s, 0), parent=head, scale=(1, 0.45, 1))

    extra = spec['extra']
    if 'horns' in extra:
        horn = mat('#A8743F', rough=0.35, coat=0.5)
        for s in (-1, 1):
            p = on_head(hc, hr, 0.55 * s, 0.70, -0.02)
            limb(p + Vector((0, -0.02, 0.0)), p + Vector((0.10 * s, 0.22, 0.40)), 0.12, horn, head)
            limb(p + Vector((0.10 * s, 0.22, 0.40)), p + Vector((0.20 * s, 0.52, 0.42)), 0.09, horn, head)
            limb(p + Vector((0.20 * s, 0.52, 0.42)), p + Vector((0.26 * s, 0.66, 0.24)), 0.065, horn, head)
    if 'fin' in extra:
        cone((0, 0.18, 3.22 + hop), 0.62, 0.04, 1.0, fur, rot=(-0.42, 0, 0.75), parent=head, scale=(0.42, 1, 1))
    if 'crest' in extra:
        crest = mat(spec['body_fur'], rough=0.5, coat=0.2)
        for i, (x, tilt) in enumerate(((-0.16, -0.35), (0, 0), (0.16, 0.35))):
            sphere((x, 0.22, 3.18 + hop - abs(x) * 0.8), (0.12, 0.10, 0.36), crest, head, rot=(-0.95, tilt, 0))
        # brown wings-as-shoulders tint
    if 'stripes' in extra:
        stripe = mat('#3A2014', rough=0.5)
        decal(hc, hr, 0.0, 0.70, 0.05, 0.20, stripe, head)
        for s in (-1, 1):
            decal(hc, hr, 0.20 * s, 0.66, 0.045, 0.15, stripe, head, spin=0.25 * s)
            decal(hc, hr, 1.02 * s, 0.10, 0.20, 0.045, stripe, head, spin=0.15 * s)
            decal(hc, hr, 1.08 * s, -0.10, 0.17, 0.04, stripe, head, spin=-0.1 * s)
    if 'mask' in extra:
        mask = mat('#2A2A33', rough=0.45)
        for s in (-1, 1):
            decal(hc, hr, 0.36 * s, 0.20, 0.40, 0.30, mask, head, spin=0.35 * s, out=-0.005)

    # pose the head
    pitch, roll = P['head']
    head.rotation_euler = (pitch, 0, roll)
    head.scale = (1.14, 1.14, 1.14)
    if pose == 'ouch':
        root.rotation_euler = (0, 0.12, 0)
    if pose == 'cheer':
        root.rotation_euler = (0, -0.04, 0)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='public/avatars')
    ap.add_argument('--chars', default=','.join(CHARACTERS))
    ap.add_argument('--poses', default=','.join(POSES))
    ap.add_argument('--size', type=int, default=384)
    ap.add_argument('--samples', type=int, default=48)
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    for key in args.chars.split(','):
        for pose in args.poses.split(','):
            reset_scene(args.size)
            bpy.context.scene.cycles.samples = args.samples
            build(CHARACTERS[key], pose)
            path = os.path.abspath(os.path.join(args.out, f'{key}-{pose}.webp'))
            bpy.context.scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            print('rendered', path, flush=True)


main()
