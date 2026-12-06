"""Build sculpted f1_car.glb and floodlight_tower.glb via Blender 5.x Python API."""

import math
from pathlib import Path

import bpy

MODELS_DIR = Path("/Users/matt/f1-strategy-lab/web/public/models")
MODELS_DIR.mkdir(parents=True, exist_ok=True)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(
    name: str,
    base_color: tuple[float, float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.4,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.1,
    emission_color: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat_weight
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = coat_roughness
        if emission_color is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(
    name: str,
    size_xyz: tuple[float, float, float],
    loc_xyz: tuple[float, float, float],
    rot_deg: tuple[float, float, float],
    mat: bpy.types.Material,
    bevel: float = 0.015,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(
        size=1.0,
        location=loc_xyz,
        rotation=tuple(math.radians(a) for a in rot_deg),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size_xyz
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
    return obj


def add_cylinder(
    name: str,
    radius: float,
    depth: float,
    verts: int,
    loc_xyz: tuple[float, float, float],
    rot_deg: tuple[float, float, float],
    mat: bpy.types.Material,
    bevel: float = 0.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts,
        radius=radius,
        depth=depth,
        location=loc_xyz,
        rotation=tuple(math.radians(a) for a in rot_deg),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
    return obj


def build_f1_car() -> None:
    clear_scene()

    # Team tintable clearcoat body material (overridden per car clone in Three.js)
    livery = make_pbr_material(
        "LiveryBody",
        (0.05, 0.36, 0.78, 1.0),
        metallic=0.55,
        roughness=0.22,
        coat_weight=1.0,
        coat_roughness=0.07,
    )
    carbon = make_pbr_material(
        "CarbonFloor", (0.07, 0.08, 0.10, 1.0), metallic=0.18, roughness=0.42
    )
    rubber = make_pbr_material("SlickRubber", (0.04, 0.04, 0.05, 1.0), metallic=0.0, roughness=0.72)
    alloy = make_pbr_material("WheelRim", (0.76, 0.78, 0.82, 1.0), metallic=0.9, roughness=0.2)
    helmet_mat = make_pbr_material(
        "Helmet", (0.94, 0.95, 0.98, 1.0), metallic=0.2, roughness=0.14, coat_weight=0.9
    )
    rain_led = make_pbr_material(
        "RainLight",
        (0.95, 0.1, 0.08, 1.0),
        emission_color=(1.0, 0.08, 0.06, 1.0),
        emission_strength=2.8,
    )

    # Blender coordinates (Z-up, nose pointing +Y so Y-up glTF export maps nose to +Z, up to +Y!)
    # Carbon Venturi Floor (1.0m scale factor so car is ~1.1 units long, 0.42 wide)
    add_box("FloorTray", (0.40, 0.72, 0.025), (0.0, -0.02, 0.04), (0, 0, 0), carbon, 0.008)
    add_box("Diffuser", (0.34, 0.16, 0.05), (0.0, -0.44, 0.06), (-14, 0, 0), carbon, 0.006)

    # Tapered Nosecone & Monocoque
    add_box("Monocoque", (0.19, 0.42, 0.11), (0.0, 0.08, 0.11), (0, 0, 0), livery, 0.028)
    add_box("NoseCone", (0.11, 0.36, 0.075), (0.0, 0.39, 0.085), (5, 0, 0), livery, 0.024)
    add_box("NoseTip", (0.075, 0.12, 0.045), (0.0, 0.56, 0.06), (8, 0, 0), livery, 0.015)

    # Multi-element Front Wing + Endplates
    add_box("FrontWingMain", (0.44, 0.10, 0.016), (0.0, 0.52, 0.036), (4, 0, 0), carbon, 0.005)
    add_box("FrontWingFlap", (0.42, 0.07, 0.014), (0.0, 0.47, 0.052), (10, 0, 0), livery, 0.004)
    for sx in (-0.215, 0.215):
        add_box(
            f"FW_Endplate_{sx:+.2f}",
            (0.016, 0.14, 0.065),
            (sx, 0.49, 0.06),
            (0, 0, 0),
            livery,
            0.005,
        )

    # Sculpted Undercut Sidepods & Engine Cover Shark Fin
    for sx in (-0.145, 0.145):
        add_box(
            f"Sidepod_{sx:+.2f}", (0.12, 0.36, 0.105), (sx, -0.05, 0.105), (0, 0, 0), livery, 0.03
        )
        add_box(
            f"Intake_{sx:+.2f}", (0.10, 0.04, 0.075), (sx, 0.12, 0.11), (0, 0, 0), carbon, 0.006
        )
    add_box("EngineCover", (0.15, 0.36, 0.13), (0.0, -0.18, 0.14), (8, 0, 0), livery, 0.03)
    add_box("SharkFin", (0.014, 0.26, 0.10), (0.0, -0.24, 0.22), (0, 0, 0), livery, 0.004)
    add_box("Airbox", (0.085, 0.14, 0.085), (0.0, 0.02, 0.21), (0, 0, 0), livery, 0.02)

    # Cockpit, Driver Helmet & Halo Safety Hoop
    add_cylinder(
        "DriverHelmet", 0.048, 0.075, 20, (0.0, 0.06, 0.175), (75, 0, 0), helmet_mat, 0.015
    )
    add_cylinder("HaloPillar", 0.012, 0.13, 12, (0.0, 0.17, 0.19), (-26, 0, 0), carbon, 0.003)
    add_cylinder("HaloHoops", 0.013, 0.22, 14, (0.0, 0.08, 0.22), (90, 0, 0), carbon, 0.004)

    # Rear Wing + DRS Beam + Rain Light
    add_box("RearWingMain", (0.28, 0.09, 0.016), (0.0, -0.45, 0.23), (-6, 0, 0), carbon, 0.004)
    add_box("RearWingFlap", (0.275, 0.07, 0.014), (0.0, -0.49, 0.265), (-22, 0, 0), livery, 0.004)
    for sx in (-0.14, 0.14):
        add_box(
            f"RW_Endplate_{sx:+.2f}",
            (0.014, 0.14, 0.19),
            (sx, -0.46, 0.17),
            (0, 0, 0),
            carbon,
            0.004,
        )
    add_box("RainLightBox", (0.028, 0.04, 0.045), (0.0, -0.49, 0.075), (0, 0, 0), rain_led, 0.005)

    # Four Wide Open-Wheel Tyres (radius 0.085, resting cleanly at z >= 0) + Suspension Arms
    wheel_coords = [
        ("FL", -0.21, 0.32, 0.085, 0.072),
        ("FR", 0.21, 0.32, 0.085, 0.072),
        ("RL", -0.215, -0.32, 0.09, 0.092),
        ("RR", 0.215, -0.32, 0.09, 0.092),
    ]
    for tag, wx, wy, wrad, wwid in wheel_coords:
        add_cylinder(f"Tyre_{tag}", wrad, wwid, 28, (wx, wy, wrad), (0, 90, 0), rubber, bevel=0.015)
        add_cylinder(
            f"Rim_{tag}",
            wrad * 0.56,
            wwid + 0.006,
            20,
            (wx, wy, wrad),
            (0, 90, 0),
            alloy,
            bevel=0.004,
        )
        # Suspension wishbone strut
        sx = -1.0 if wx < 0 else 1.0
        add_box(
            f"Susp_{tag}",
            (0.14, 0.032, 0.014),
            (sx * 0.12, wy, wrad),
            (0, 0, sx * 8.0),
            carbon,
            0.002,
        )

    out = MODELS_DIR / "f1_car.glb"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_materials="EXPORT",
        export_yup=True,
    )
    print(f"Exported {out}")


def build_floodlight_tower() -> None:
    clear_scene()
    steel = make_pbr_material("TowerSteel", (0.76, 0.78, 0.82, 1.0), metallic=0.82, roughness=0.3)
    housing = make_pbr_material(
        "LampHousing", (0.14, 0.16, 0.20, 1.0), metallic=0.5, roughness=0.45
    )
    bulb = make_pbr_material(
        "FloodlightEmissive",
        (1.0, 0.96, 0.88, 1.0),
        emission_color=(1.0, 0.94, 0.82, 1.0),
        emission_strength=5.5,
    )

    add_cylinder("BasePlinth", 0.24, 0.24, 16, (0.0, 0.0, 0.12), (0, 0, 0), housing, 0.02)
    add_cylinder("LowerMast", 0.11, 2.2, 16, (0.0, 0.0, 1.32), (0, 0, 0), steel, 0.01)
    add_cylinder("SweptBoom", 0.085, 1.8, 16, (0.0, 0.34, 3.1), (-24, 0, 0), steel, 0.01)
    add_box("LuminaireFrame", (0.85, 0.18, 0.42), (0.0, 0.74, 3.88), (28, 0, 0), housing, 0.02)
    add_box("LuminaireFace", (0.76, 0.05, 0.34), (0.0, 0.82, 3.84), (28, 0, 0), bulb, 0.01)

    out = MODELS_DIR / "floodlight_tower.glb"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_materials="EXPORT",
        export_yup=True,
    )
    print(f"Exported {out}")


if __name__ == "__main__":
    build_f1_car()
    build_floodlight_tower()
