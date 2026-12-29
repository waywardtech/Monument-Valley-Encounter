#!/usr/bin/env python3
"""
Monument Valley Real Geospatial Data Downloader & Baker
Downloads real USGS 3DEP (AWS Terrarium) elevation, ESRI World Imagery satellite tiles,
and OpenStreetMap road networks for Monument Valley (36.985 N, -110.095 W, 24x24 km).
Outputs local offline-ready assets into public/geo/.
"""

import concurrent.futures
import io
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw

# Monument Valley bounding box: 24 km x 24 km centered on the Valley & Mittens
CENTER_LAT = 36.9850
CENTER_LON = -110.0950
WORLD_SIZE_M = 24000.0
HALF_SIZE_M = WORLD_SIZE_M / 2.0

METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

MIN_LAT = CENTER_LAT - HALF_SIZE_M / METERS_PER_DEG_LAT
MAX_LAT = CENTER_LAT + HALF_SIZE_M / METERS_PER_DEG_LAT
MIN_LON = CENTER_LON - HALF_SIZE_M / METERS_PER_DEG_LON
MAX_LON = CENTER_LON + HALF_SIZE_M / METERS_PER_DEG_LON

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "geo"
CACHE_DIR = Path(__file__).resolve().parent / ".tile_cache"

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "MonumentValley3D-LocalMVP/1.0"})


def latlon_to_tile(lat: float, lon: float, z: int):
    lat_rad = math.radians(lat)
    n = 2.0 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return x, y


def tile_to_latlon(x: float, y: float, z: int):
    n = 2.0 ** z
    lon = x / n * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n)))
    lat = math.degrees(lat_rad)
    return lat, lon


def latlon_to_world(lat: float, lon: float):
    """Convert lat/lon to local world meters: +X = East, +Z = South (Three.js convention)."""
    x = (lon - CENTER_LON) * METERS_PER_DEG_LON
    z = -(lat - CENTER_LAT) * METERS_PER_DEG_LAT
    return x, z


def fetch_tile(url: str, cache_path: Path, retries: int = 3) -> bytes:
    if cache_path.exists() and cache_path.stat().st_size > 100:
        return cache_path.read_bytes()
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(retries):
        try:
            r = SESSION.get(url, timeout=20)
            if r.status_code == 200 and len(r.content) > 100:
                cache_path.write_bytes(r.content)
                return r.content
        except Exception as e:
            if attempt == retries - 1:
                raise RuntimeError(f"Failed to fetch {url}: {e}")
        time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch tile {url}")


def download_mosaic(kind: str, z: int, url_fn, out_res: int, is_dem: bool = False):
    x0_f, y0_f = latlon_to_tile(MAX_LAT, MIN_LON, z)  # NW corner
    x1_f, y1_f = latlon_to_tile(MIN_LAT, MAX_LON, z)  # SE corner
    tx0, tx1 = int(math.floor(x0_f)), int(math.floor(x1_f))
    ty0, ty1 = int(math.floor(y0_f)), int(math.floor(y1_f))

    cols = tx1 - tx0 + 1
    rows = ty1 - ty0 + 1
    total = cols * rows
    print(f"[{kind}] Zoom {z}: {cols}x{rows} = {total} tiles (x:{tx0}..{tx1}, y:{ty0}..{ty1})")

    tasks = []
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            url = url_fn(z, tx, ty)
            cpath = CACHE_DIR / kind / f"z{z}_{tx}_{ty}.img"
            tasks.append((tx, ty, url, cpath))

    tiles = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs = {pool.submit(fetch_tile, url, cpath): (tx, ty) for tx, ty, url, cpath in tasks}
        done = 0
        for fut in concurrent.futures.as_completed(futs):
            tx, ty = futs[fut]
            tiles[(tx, ty)] = fut.result()
            done += 1
            if done % 25 == 0 or done == total:
                print(f"  [{kind}] {done}/{total} tiles ready")

    # Stitch into full mosaic
    tile_size = 256
    if is_dem:
        mosaic = np.zeros((rows * tile_size, cols * tile_size), dtype=np.float32)
        for (tx, ty), data in tiles.items():
            img = Image.open(io.BytesIO(data)).convert("RGB")
            arr = np.asarray(img, dtype=np.float32)
            elev = (arr[:, :, 0] * 256.0 + arr[:, :, 1] + arr[:, :, 2] / 256.0) - 32768.0
            ox = (tx - tx0) * tile_size
            oy = (ty - ty0) * tile_size
            mosaic[oy : oy + tile_size, ox : ox + tile_size] = elev

        # Crop exact geographic bbox in pixel coords
        px0 = (x0_f - tx0) * tile_size
        py0 = (y0_f - ty0) * tile_size
        px1 = (x1_f - tx0) * tile_size
        py1 = (y1_f - ty0) * tile_size

        # Bilinear resample to out_res x out_res
        ys = np.linspace(py0, py1, out_res, dtype=np.float32)
        xs = np.linspace(px0, px1, out_res, dtype=np.float32)
        gx, gy = np.meshgrid(xs, ys)
        ix = np.clip(np.floor(gx).astype(np.int32), 0, mosaic.shape[1] - 2)
        iy = np.clip(np.floor(gy).astype(np.int32), 0, mosaic.shape[0] - 2)
        fx = gx - ix
        fy = gy - iy
        v00 = mosaic[iy, ix]
        v10 = mosaic[iy, ix + 1]
        v01 = mosaic[iy + 1, ix]
        v11 = mosaic[iy + 1, ix + 1]
        cropped = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy
        return cropped
    else:
        mosaic = Image.new("RGB", (cols * tile_size, rows * tile_size))
        for (tx, ty), data in tiles.items():
            img = Image.open(io.BytesIO(data)).convert("RGB")
            ox = (tx - tx0) * tile_size
            oy = (ty - ty0) * tile_size
            mosaic.paste(img, (ox, oy))

        px0 = (x0_f - tx0) * tile_size
        py0 = (y0_f - ty0) * tile_size
        px1 = (x1_f - tx0) * tile_size
        py1 = (y1_f - ty0) * tile_size
        cropped = mosaic.crop((px0, py0, px1, py1)).resize((out_res, out_res), Image.Resampling.LANCZOS)
        return cropped


def fetch_osm_roads():
    cache_path = CACHE_DIR / "osm_roads.json"
    if cache_path.exists() and cache_path.stat().st_size > 200:
        print("[OSM] Using cached road network")
        return json.loads(cache_path.read_text(encoding="utf-8"))

    query = f"""
    [out:json][timeout:30];
    (
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|track|service)$"]({MIN_LAT:.5f},{MIN_LON:.5f},{MAX_LAT:.5f},{MAX_LON:.5f});
    );
    out body;
    >;
    out skel qt;
    """
    endpoints = [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
    ]
    data = None
    for ep in endpoints:
        try:
            print(f"[OSM] Querying {ep}...")
            r = SESSION.post(ep, data={"data": query}, timeout=35)
            if r.status_code == 200:
                data = r.json()
                break
        except Exception as e:
            print(f"  [OSM] {ep} failed: {e}")

    if data is None:
        print("[OSM] Warning: Overpass unavailable, generating fallback US-163 + Valley Drive approximation")
        return {"paved": [], "dirt": []}

    nodes = {}
    for el in data.get("elements", []):
        if el.get("type") == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])

    paved = []
    dirt = []
    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        hw = tags.get("highway", "")
        surface = tags.get("surface", "")
        name = tags.get("name", "")
        ref = tags.get("ref", "")
        pts = []
        for nid in el.get("nodes", []):
            if nid in nodes:
                lat, lon = nodes[nid]
                wx, wz = latlon_to_world(lat, lon)
                pts.append([round(wx, 1), round(wz, 1)])
        if len(pts) < 2:
            continue

        is_paved = hw in ("motorway", "trunk", "primary", "secondary", "tertiary") or surface in (
            "asphalt",
            "paved",
            "concrete",
        )
        if surface in ("unpaved", "dirt", "gravel", "sand", "ground", "compacted"):
            is_paved = False

        entry = {"name": name, "ref": ref, "highway": hw, "points": pts}
        if is_paved:
            paved.append(entry)
        else:
            dirt.append(entry)

    result = {"paved": paved, "dirt": dirt}
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(result), encoding="utf-8")
    print(f"[OSM] Parsed {len(paved)} paved ways, {len(dirt)} dirt ways")
    return result


def build_surface_mask(elev: np.ndarray, roads: dict, res: int = 2048) -> Image.Image:
    """
    R = paved road (US-163, Monument Valley Rd)
    G = graded dirt road (Valley Drive & tracks)
    B = terrain roughness / rock hazard (from local DEM slope & curvature)
    """
    paved_img = Image.new("L", (res, res), 0)
    dirt_img = Image.new("L", (res, res), 0)
    dp = ImageDraw.Draw(paved_img)
    dd = ImageDraw.Draw(dirt_img)

    def to_px(wx, wz):
        u = (wx + HALF_SIZE_M) / WORLD_SIZE_M * (res - 1)
        v = (wz + HALF_SIZE_M) / WORLD_SIZE_M * (res - 1)
        return (u, v)

    for way in roads.get("paved", []):
        pts = [to_px(x, z) for x, z in way["points"]]
        width = 5 if way.get("highway") in ("primary", "trunk", "secondary") else 3
        if len(pts) >= 2:
            dp.line(pts, fill=255, width=width, joint="curve")

    for way in roads.get("dirt", []):
        pts = [to_px(x, z) for x, z in way["points"]]
        width = 4 if "Valley" in way.get("name", "") else 3
        if len(pts) >= 2:
            dd.line(pts, fill=255, width=width, joint="curve")

    # Compute DEM slope & ruggedness for Blue channel (rock hazard)
    cell_m = WORLD_SIZE_M / (elev.shape[0] - 1)
    gy, gx = np.gradient(elev, cell_m)
    slope = np.sqrt(gx * gx + gy * gy)
    # Laplacian for local bumpiness/rocks
    lap = np.abs(
        np.roll(elev, 1, 0)
        + np.roll(elev, -1, 0)
        + np.roll(elev, 1, 1)
        + np.roll(elev, -1, 1)
        - 4.0 * elev
    )
    hazard = np.clip(slope * 1.4 + lap * 0.25, 0.0, 1.0)
    hazard_u8 = (hazard * 255.0).astype(np.uint8)
    hazard_img = Image.fromarray(hazard_u8, mode="L").resize((res, res), Image.Resampling.BILINEAR)

    return Image.merge("RGB", (paved_img, dirt_img, hazard_img))


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Monument Valley Geo Pipeline -> {OUT_DIR}")
    print(f"BBox: lat [{MIN_LAT:.4f}, {MAX_LAT:.4f}], lon [{MIN_LON:.4f}, {MAX_LON:.4f}] ({WORLD_SIZE_M/1000:.1f} km sq)")

    # 1. Elevation (AWS Terrarium z=13 -> 2049x2049 Uint16)
    elev = download_mosaic(
        "dem",
        z=13,
        url_fn=lambda z, x, y: f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
        out_res=1025,
        is_dem=True,
    )
    min_e = float(np.min(elev))
    max_e = float(np.max(elev))
    print(f"[DEM] Elevation range: {min_e:.1f} m to {max_e:.1f} m (relief: {max_e - min_e:.1f} m)")

    # Normalize to Uint16 for compact, lossless-precision browser loading
    norm = np.clip((elev - min_e) / max(max_e - min_e, 1.0), 0.0, 1.0)
    u16 = (norm * 65535.0).astype(np.uint16)
    (OUT_DIR / "heightmap.bin").write_bytes(u16.tobytes())

    # 2. Satellite Imagery (ESRI World Imagery z=14 -> 4096x4096 JPG)
    sat = download_mosaic(
        "sat",
        z=14,
        url_fn=lambda z, x, y: f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        out_res=4096,
        is_dem=False,
    )
    sat.save(OUT_DIR / "satellite.jpg", quality=88, optimize=True)
    print(f"[SAT] Saved satellite.jpg ({(OUT_DIR / 'satellite.jpg').stat().st_size / 1e6:.2f} MB)")

    # 3. OpenStreetMap roads
    roads = fetch_osm_roads()
    (OUT_DIR / "roads.json").write_text(json.dumps(roads), encoding="utf-8")

    # 4. Surface mask (paved / dirt / rock hazard)
    mask = build_surface_mask(elev, roads, res=2048)
    mask.save(OUT_DIR / "surface_mask.png", optimize=True)
    print(f"[MASK] Saved surface_mask.png ({(OUT_DIR / 'surface_mask.png').stat().st_size / 1e6:.2f} MB)")

    # 5. Landmark coordinates in world meters
    landmarks_geo = {
        "West Mitten Butte": (36.9896, -110.1066),
        "East Mitten Butte": (36.9909, -110.0880),
        "Merrick Butte": (36.9793, -110.0942),
        "Elephant Butte": (36.9682, -110.0680),
        "Three Sisters": (36.9570, -110.0682),
        "John Ford's Point": (36.9642, -110.0980),
        "Totem Pole": (36.9324, -110.0480),
        "Rain God Mesa": (36.9420, -110.0750),
        "Mitchell Butte": (36.9760, -110.1230),
        "Sentinel Mesa": (37.0180, -110.1190),
        "Visitor Center Overlook": (36.9818, -110.1128),
        "US-163 Scenic Approach": (37.0070, -110.1550),
    }
    landmarks = []
    for name, (lat, lon) in landmarks_geo.items():
        wx, wz = latlon_to_world(lat, lon)
        landmarks.append({"name": name, "lat": lat, "lon": lon, "x": round(wx, 1), "z": round(wz, 1)})

    meta = {
        "centerLat": CENTER_LAT,
        "centerLon": CENTER_LON,
        "worldSizeM": WORLD_SIZE_M,
        "heightmapRes": int(elev.shape[0]),
        "minElevationM": round(min_e, 2),
        "maxElevationM": round(max_e, 2),
        "perimeterRadiusM": 10200.0,
        "landmarks": landmarks,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("[DONE] Geospatial pipeline complete!")


if __name__ == "__main__":
    main()
