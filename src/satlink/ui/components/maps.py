"""Componentes HTML/canvas embebidos: HUD, mapa 2D y globo 3D."""

import base64
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
import streamlit as st

from satlink.core.propagator import EARTH_RADIUS_KM

ASSETS = Path(__file__).resolve().parent.parent / "assets"

_FALLBACK_HEIGHTS = {"hud": 84, "tracker": 420, "globe": 560}


@lru_cache(maxsize=None)
def read_asset(name: str) -> str:
    return (ASSETS / name).read_text(encoding="utf-8")


def to_js(data) -> str:
    """JSON seguro para incrustar dentro de <script>."""
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")


def embed_html(html: str, kind: str):
    """
    Incrusta HTML en un iframe. Los lienzos (mapa y globo) fijan su propia altura y el iframe
    la mide; el HUD es más bajo que el mínimo medible, así que su altura la fija el CSS
    (`.st-key-hud iframe`) y aquí solo se da un valor inicial.
    """
    if hasattr(st, "iframe"):
        st.iframe(html, height=_FALLBACK_HEIGHTS["hud"] if kind == "hud" else "content")
    else:  # pragma: no cover - Streamlit < 1.50
        st.components.v1.html(html, height=_FALLBACK_HEIGHTS[kind])


_STAGE_CSS = """
html,body{margin:0;overflow:hidden;background:transparent}
#stage{position:relative;width:100%;overflow:hidden;box-sizing:border-box;border-radius:8px;
border:1px solid rgba(103,212,255,.28);background:#040c14}
#cv{display:block;width:100%;height:100%}
"""


# --- datos cacheados -------------------------------------------------------------
@st.cache_data(show_spinner=False)
def world_outline_json() -> str:
    """Contornos 110m como anillos planos [lon,lat,lon,lat,...] con 2 decimales."""
    world = json.loads(read_asset("world_110m_admin_0_countries.geojson"))
    rings = []
    for feature in world.get("features", []):
        geometry = feature.get("geometry") or {}
        coords = geometry.get("coordinates") or []
        if geometry.get("type") == "Polygon":
            polygons = [coords]
        elif geometry.get("type") == "MultiPolygon":
            polygons = coords
        else:
            continue
        for polygon in polygons:
            if polygon and len(polygon[0]) >= 3:
                rings.append([round(v, 2) for point in polygon[0] for v in point[:2]])
    return to_js(rings)


@st.cache_data(show_spinner=False)
def globe_land_arrays() -> tuple[str, str]:
    """Puntos de tierra (rejilla de 1°, diezmada en tablero) como Int8/Int16 en base64."""
    surface = np.load(ASSETS / "world_50m_surface.npz")
    mask = surface["mask"] > 0.5
    mask[::2, 1::2] = False
    mask[1::2, ::2] = False
    lat_idx, lon_idx = np.nonzero(mask)
    lats = surface["latitudes"][lat_idx].round().astype(np.int8)
    lons = surface["longitudes"][lon_idx].round().astype(np.int16)
    return (
        base64.b64encode(lats.tobytes()).decode(),
        base64.b64encode(lons.astype("<i2").tobytes()).decode(),
    )


# --- constructores de página -----------------------------------------------------
def _page(css: str, body: str, data: dict, script: str) -> str:
    return (
        "<!DOCTYPE html><html><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<style>{css}</style></head><body>{body}"
        f"<script>const data={to_js(data)};</script><script>{script}</script></body></html>"
    )


def render_tracker(track, name: str, station: tuple[float, float]):
    points = [
        [int(ms), round(float(la), 4), round(float(lo), 4)]
        for ms, la, lo in zip(track["timestamp_ms"], track["latitude"], track["longitude"])
    ]
    css = _STAGE_CSS + (
        "#stage{height:clamp(250px,52vw,540px)}"
        ".zb{position:absolute;right:8px;bottom:8px;display:flex;gap:6px}"
        ".zb button{width:40px;height:40px;border-radius:6px;border:1px solid rgba(103,212,255,.4);"
        "background:rgba(7,28,45,.92);color:#67d4ff;font:600 22px/1 sans-serif;cursor:pointer}"
        ".zb button:active{background:rgba(103,212,255,.25)}"
    )
    body = (
        "<div id='stage'><canvas id='cv'></canvas>"
        "<div class='zb'><button id='zout' aria-label='Alejar'>−</button>"
        "<button id='zin' aria-label='Acercar'>+</button></div></div>"
    )
    page = _page(css, body, {"track": points, "name": name, "station": list(station), "outline": None}, "")
    # el contorno (grande y cacheado) se inserta sin volver a serializarlo
    page = page.replace('"outline":null', '"outline":' + world_outline_json(), 1)
    embed_html(page.replace("</body>", f"<script>{read_asset('tracker.js')}</script></body>"), "tracker")


def render_globe(track, station: tuple[float, float]):
    lat_b64, lon_b64 = globe_land_arrays()
    points = [
        [int(ms), round(float(la), 3), round(float(lo), 3), round(float(al), 1)]
        for ms, la, lo, al in zip(
            track["timestamp_ms"], track["latitude"], track["longitude"], track["altitude_km"]
        )
    ]
    css = _STAGE_CSS + "#stage{height:clamp(360px,64vw,620px);background:#020b19}#cv{cursor:grab;touch-action:pan-y}"
    data = {
        "landLat": lat_b64,
        "landLon": lon_b64,
        "track": points,
        "station": list(station),
        "earthRadius": float(EARTH_RADIUS_KM),
    }
    embed_html(_page(css, "<div id='stage'><canvas id='cv'></canvas></div>", data, read_asset("globe.js")), "globe")


def render_hud(satellite: str, station: str, passes_ms, continuous: bool, gps_using: bool):
    data = {
        "satellite": satellite,
        "station": station,
        "passes": passes_ms,
        "continuous": continuous,
        "gpsUsing": gps_using,
        "gpsAria": "Usando ubicación" if gps_using else "Usar mi ubicación actual",
        "locationCss": read_asset("location.css"),
    }
    css = """
    html,body{margin:0;background:transparent;font-family:'Rajdhani',sans-serif;color:#edf8ff}
    .box{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;padding:2px 0 4px}
    .c{position:relative;display:flex;min-width:0;min-height:68px;flex-direction:column;justify-content:center;
    align-items:center;gap:5px;padding:9px 8px;overflow:hidden;text-align:center;box-sizing:border-box;
    background:linear-gradient(145deg,rgba(13,45,69,.9),rgba(7,28,45,.96));border:1px solid rgba(103,212,255,.2);border-radius:5px}
    .c::before{content:"";position:absolute;top:0;left:22%;width:56%;height:2px;background:linear-gradient(90deg,transparent,var(--a),transparent)}
    .c:nth-child(1){--a:#7ad6ff}.c:nth-child(2){--a:#a1c9ff}.c:nth-child(3){--a:#7ee3ff}.c:nth-child(4){--a:#c5d9ff}
    .l{color:#c3d6e6;font-size:13px;font-weight:700;line-height:1.15;text-transform:uppercase}
    .v{color:var(--a);font-family:'DM Mono',monospace;font-size:16px;font-weight:500;line-height:1.2;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    @media (max-width:700px){.box{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    .c{min-height:58px;padding:7px 6px;gap:3px}.l{font-size:11.5px}.v{font-size:13.5px}}
    """
    body = (
        "<div class='box'>"
        "<div class='c'><div class='l'>🛰️ Satélite activo</div><div class='v' id='v-sat'></div></div>"
        "<div class='c'><div class='l'>📡 Estación terrestre</div><div class='v' id='v-gs'></div></div>"
        "<div class='c'><div class='l' id='l-pass'>Próximo pase</div><div class='v' id='v-pass'>--</div></div>"
        "<div class='c'><div class='l'>🕒 Reloj misión UTC</div><div class='v' id='v-clock'>--:--:-- UTC</div></div>"
        "</div>"
    )
    fonts = (
        "<link rel='stylesheet' href='https://fonts.googleapis.com/css2?family="
        "DM+Mono:wght@500&family=Rajdhani:wght@600;700&display=swap'>"
    )
    page = _page(css, body, data, read_asset("hud.js")).replace("</head>", fonts + "</head>", 1)
    embed_html(page, "hud")
