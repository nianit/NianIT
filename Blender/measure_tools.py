bl_info = {
    "name": "Measure Tools",
    "author": "NianIT",
    "version": (1, 0, 0),
    "blender": (4, 0, 0),
    "location": "View3D > Sidebar (N) > Mät",
    "description": "Mät avstånd, kantlängd, vinkel, area, volym och mått i world space",
    "category": "3D View",
}

import math

import blf
import bmesh
import bpy
import gpu
from bpy_extras.view3d_utils import location_3d_to_region_2d
from gpu_extras.batch import batch_for_shader
from mathutils import Vector

_draw_handle = None


# ---------- Formatering ----------

def _fmt(context, value, category="LENGTH"):
    us = context.scene.unit_settings
    power = {"LENGTH": 1, "AREA": 2, "VOLUME": 3}[category]
    if us.system == "NONE":
        return f"{value:.4f}"
    return bpy.utils.units.to_string(
        us.system, category, value * us.scale_length ** power,
        precision=4, split_unit=us.use_separate,
    )


def _angle(a, b, c):
    """Vinkel i b mellan ba och bc, grader."""
    v1, v2 = a - b, c - b
    if v1.length == 0 or v2.length == 0:
        return 0.0
    return math.degrees(v1.angle(v2))


# ---------- Datainsamling ----------

def _edit_mesh_objects(context):
    return [o for o in context.objects_in_mode if o.type == "MESH"]


def _selected_points(context):
    """Valda punkter i world space. Edit mode: vertices (i valordning om möjligt). Object mode: origins."""
    if context.mode == "EDIT_MESH":
        pts = []
        for o in _edit_mesh_objects(context):
            bm = bmesh.from_edit_mesh(o.data)
            mw = o.matrix_world
            sel = [v for v in bm.verts if v.select]
            hist = [e for e in bm.select_history if isinstance(e, bmesh.types.BMVert)]
            ordered = hist if len(hist) == len(sel) else sel
            pts.extend(mw @ v.co for v in ordered)
        return pts
    if context.mode == "OBJECT":
        objs = list(context.selected_objects)
        act = context.active_object
        if act in objs:  # aktivt objekt sist, ger förutsägbar ordning
            objs.remove(act)
            objs.append(act)
        return [o.matrix_world.translation.copy() for o in objs]
    return []


def _edit_stats(context):
    edge_len = 0.0
    area = 0.0
    ne = nf = 0
    for o in _edit_mesh_objects(context):
        bm = bmesh.from_edit_mesh(o.data)
        mw = o.matrix_world
        for e in bm.edges:
            if e.select:
                ne += 1
                edge_len += (mw @ e.verts[0].co - mw @ e.verts[1].co).length
        for f in bm.faces:
            if f.select:
                nf += 1
                co = [mw @ v.co for v in f.verts]
                n = Vector()
                for i in range(len(co)):
                    n += co[i].cross(co[(i + 1) % len(co)])
                area += n.length / 2
    return ne, edge_len, nf, area


def _object_area_volume(context, obj):
    dg = context.evaluated_depsgraph_get()
    bm = bmesh.new()
    try:
        bm.from_object(obj, dg)
        bm.transform(obj.matrix_world)
        area = sum(f.calc_area() for f in bm.faces)
        manifold = all(e.is_manifold for e in bm.edges) and len(bm.edges) > 0
        volume = bm.calc_volume(signed=False) if manifold else None
    finally:
        bm.free()
    return area, volume


# ---------- Viewport-overlay ----------

def _draw_overlay():
    context = bpy.context
    props = getattr(context.scene, "measure_tools", None)
    if props is None or not props.show_overlay:
        return
    pts = _selected_points(context)
    if not 2 <= len(pts) <= 3:
        return

    region, rv3d = context.region, context.region_data
    pts2d = [location_3d_to_region_2d(region, rv3d, p) for p in pts]
    if any(p is None for p in pts2d):
        return

    shader = gpu.shader.from_builtin("UNIFORM_COLOR")
    gpu.state.blend_set("ALPHA")
    gpu.state.line_width_set(2.0)
    batch = batch_for_shader(shader, "LINE_STRIP", {"pos": [(p.x, p.y) for p in pts2d]})
    shader.bind()
    shader.uniform_float("color", (1.0, 0.8, 0.1, 0.9))
    batch.draw(shader)
    gpu.state.line_width_set(1.0)
    gpu.state.blend_set("NONE")

    font = 0
    blf.size(font, 14)
    blf.color(font, 1.0, 1.0, 1.0, 1.0)
    blf.enable(font, blf.SHADOW)
    blf.shadow(font, 3, 0.0, 0.0, 0.0, 1.0)
    for i in range(len(pts) - 1):
        mid = (pts2d[i] + pts2d[i + 1]) / 2
        blf.position(font, mid.x + 6, mid.y + 6, 0)
        blf.draw(font, _fmt(context, (pts[i + 1] - pts[i]).length))
    if len(pts) == 3:
        blf.position(font, pts2d[1].x + 6, pts2d[1].y - 18, 0)
        blf.draw(font, f"{_angle(*pts):.2f}°")
    blf.disable(font, blf.SHADOW)


def _toggle_overlay(self, context):
    for area in context.screen.areas:
        if area.type == "VIEW_3D":
            area.tag_redraw()


# ---------- UI ----------

class MeasureToolsProps(bpy.types.PropertyGroup):
    show_overlay: bpy.props.BoolProperty(
        name="Visa i viewport", default=False, update=_toggle_overlay,
        description="Rita linje, avstånd och vinkel mellan 2–3 valda punkter/objekt",
    )
    calc_area_volume: bpy.props.BoolProperty(
        name="Area/volym", default=False,
        description="Beräkna area och volym för aktivt objekt (med modifiers). Kan vara tungt på stora meshar",
    )


class MEASURE_OT_copy(bpy.types.Operator):
    bl_idname = "measure_tools.copy"
    bl_label = "Kopiera"
    bl_description = "Kopiera värdet till urklipp"
    bl_options = {"INTERNAL"}

    value: bpy.props.StringProperty()

    def execute(self, context):
        context.window_manager.clipboard = self.value
        self.report({"INFO"}, f"Kopierat: {self.value}")
        return {"FINISHED"}


def _row(layout, label, value):
    row = layout.row(align=True)
    row.label(text=label)
    row.label(text=value)
    row.operator(MEASURE_OT_copy.bl_idname, text="", icon="COPYDOWN").value = value


class VIEW3D_PT_measure_tools(bpy.types.Panel):
    bl_label = "Mät"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Mät"

    def draw(self, context):
        layout = self.layout
        props = context.scene.measure_tools
        layout.prop(props, "show_overlay")

        pts = _selected_points(context)
        box = layout.box()
        kind = "vertices" if context.mode == "EDIT_MESH" else "objekt"
        box.label(text=f"Valda {kind}: {len(pts)}", icon="DRIVER_DISTANCE")

        if len(pts) == 2:
            d = pts[1] - pts[0]
            _row(box, "Avstånd", _fmt(context, d.length))
            _row(box, "ΔX", _fmt(context, abs(d.x)))
            _row(box, "ΔY", _fmt(context, abs(d.y)))
            _row(box, "ΔZ", _fmt(context, abs(d.z)))
        elif len(pts) == 3:
            _row(box, "1 → 2", _fmt(context, (pts[1] - pts[0]).length))
            _row(box, "2 → 3", _fmt(context, (pts[2] - pts[1]).length))
            _row(box, "1 → 3", _fmt(context, (pts[2] - pts[0]).length))
            _row(box, "Vinkel i 2", f"{_angle(*pts):.2f}°")
        elif len(pts) > 3:
            total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
            _row(box, "Polyline", _fmt(context, total))
        else:
            box.label(text="Välj 2–3 punkter för avstånd/vinkel")

        if context.mode == "EDIT_MESH":
            ne, edge_len, nf, area = _edit_stats(context)
            box = layout.box()
            box.label(text="Markering", icon="EDGESEL")
            _row(box, f"Kantlängd ({ne})", _fmt(context, edge_len))
            _row(box, f"Ytarea ({nf})", _fmt(context, area, "AREA"))

        obj = context.active_object
        if context.mode == "OBJECT" and obj is not None:
            box = layout.box()
            box.label(text=obj.name, icon="OBJECT_DATA")
            dim = obj.dimensions
            _row(box, "X", _fmt(context, dim.x))
            _row(box, "Y", _fmt(context, dim.y))
            _row(box, "Z", _fmt(context, dim.z))
            if obj.type == "MESH":
                box.prop(props, "calc_area_volume")
                if props.calc_area_volume:
                    area, volume = _object_area_volume(context, obj)
                    _row(box, "Ytarea", _fmt(context, area, "AREA"))
                    if volume is None:
                        box.label(text="Volym: mesh är inte manifold", icon="ERROR")
                    else:
                        _row(box, "Volym", _fmt(context, volume, "VOLUME"))


classes = (MeasureToolsProps, MEASURE_OT_copy, VIEW3D_PT_measure_tools)


def register():
    for c in classes:
        bpy.utils.register_class(c)
    bpy.types.Scene.measure_tools = bpy.props.PointerProperty(type=MeasureToolsProps)
    global _draw_handle
    _draw_handle = bpy.types.SpaceView3D.draw_handler_add(_draw_overlay, (), "WINDOW", "POST_PIXEL")


def unregister():
    global _draw_handle
    if _draw_handle is not None:
        bpy.types.SpaceView3D.draw_handler_remove(_draw_handle, "WINDOW")
        _draw_handle = None
    del bpy.types.Scene.measure_tools
    for c in reversed(classes):
        bpy.utils.unregister_class(c)


if __name__ == "__main__":
    register()
