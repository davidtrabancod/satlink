"""SatLink Studio — panel de control Streamlit."""

import sys
from datetime import datetime, timezone
from html import escape
from pathlib import Path

try:
    import satlink  # noqa: F401
except ImportError:  # ejecución directa sin `pip install -e .`
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import numpy as np
import streamlit as st
from streamlit_geolocation import streamlit_geolocation

from satlink.core.fetcher import fetch_tle_by_group
from satlink.core.link_budget import (
    GroundStationReceiver,
    LinkBudgetCalculator,
    SatelliteTransmitter,
    doppler_shift_hz,
)
from satlink.core.passes import PassPredictor
from satlink.core.propagator import OrbitPropagator
from satlink.ui.components import charts, maps

st.set_page_config(
    page_title="SatLink Studio — Mission Control",
    page_icon="🛰️",
    layout="wide",
    initial_sidebar_state="auto",  # en móvil arranca plegada para no tapar la app
)

TABS = ["Tracker 2D", "Globo 3D", "Predicción de Pases", "Link Budget & Doppler"]
GROUPS = ["stations", "starlink", "geo", "active"]
STALE_WARNING_DAYS = 3

# --- estilos ------------------------------------------------------------------
_FONTS = (
    "@import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500"
    "&family=Rajdhani:wght@500;600;700&family=Space+Grotesk:wght@600&display=swap');"
)
st.markdown(f"<style>{_FONTS}\n{maps.read_asset('style.css')}</style>", unsafe_allow_html=True)

st.html(
    """
<header class="satlink-masthead" aria-label="SatLink Studio">
    <div class="masthead-kicker">
        <span class="masthead-status" aria-hidden="true"></span>
        <span>MISSION CONTROL</span><span class="masthead-separator">//</span><span>ORBITAL NETWORK</span>
    </div>
    <h1 class="satlink-wordmark">
        <span class="wordmark-satlink">SATLINK</span><span class="wordmark-studio">STUDIO</span>
    </h1>
    <p class="masthead-description">
        Plataforma de seguimiento orbital, astrodinámica y simulación de radiofrecuencia (RF)
    </p>
</header>
"""
)

# --- estado de sesión -----------------------------------------------------------
_DEFAULTS = {
    "gs_lat": 43.5357,
    "gs_lon": -5.6615,
    "gs_alt": 10.0,
    "gs_using_location": False,
    "_gs_location_signature": None,
    "tab": "Globo 3D",
    "_last_tab": "Globo 3D",
}
for _key, _value in _DEFAULTS.items():
    st.session_state.setdefault(_key, _value)


def _mark_ground_station_manual():
    st.session_state.gs_using_location = False


def _keep_tab():
    """El control segmentado devuelve None al pulsar la pestaña activa: se restaura."""
    if st.session_state.tab is None:
        st.session_state.tab = st.session_state._last_tab
    else:
        st.session_state._last_tab = st.session_state.tab


def _sidebar_section(index: str, kicker: str, title: str, badge: str):
    st.sidebar.markdown(
        f"""<div class="sidebar-section" role="heading" aria-level="3">
        <span class="sidebar-section-index">{index}</span>
        <span class="sidebar-section-copy">
            <span class="sidebar-section-kicker">{kicker}</span>
            <span class="sidebar-section-title">{title}</span>
        </span>
        <span class="sidebar-section-badge">{badge}</span></div>""",
        unsafe_allow_html=True,
    )


# --- datos cacheados ------------------------------------------------------------
@st.cache_resource(ttl=3600, show_spinner=False)
def load_satellites(group_name):
    # cache_resource evita copiar/deserializar miles de TLE en cada interacción
    return fetch_tle_by_group(group_name)


@st.cache_resource(max_entries=16, show_spinner=False)
def get_propagator(name, line1, line2):
    return OrbitPropagator(name, line1, line2)


@st.cache_resource(max_entries=16, show_spinner=False)
def get_predictor(name, line1, line2):
    return PassPredictor(name, line1, line2)


@st.cache_data(ttl=600, show_spinner=False)
def predict_passes_cached(name, line1, line2, lat, lon, alt, min_el):
    return get_predictor(name, line1, line2).predict_passes(
        lat, lon, alt_m=alt, days=3, min_elevation_deg=min_el
    )


@st.cache_data(ttl=60, show_spinner=False)
def ground_track_cached(name, line1, line2, minutes):
    return get_propagator(name, line1, line2).get_ground_track(
        minutes_past=minutes, minutes_future=minutes
    )


@st.cache_data(ttl=3600, show_spinner=False)
def pass_trajectory_cached(name, line1, line2, lat, lon, alt, aos, los):
    return get_predictor(name, line1, line2).get_pass_trajectory(
        lat, lon, aos, los, step_seconds=5, alt_m=alt
    )


# --- barra lateral: satélite ----------------------------------------------------
st.sidebar.markdown(
    '<div class="sidebar-identity"><span class="sidebar-identity-title">MISSION CONSOLE</span></div>',
    unsafe_allow_html=True,
)
_sidebar_section("01", "Configuración satelital", "Satélite", "TLE")
group = st.sidebar.selectbox("Grupo CelesTrak", GROUPS, index=0)

try:
    with st.spinner("🛰️ Cargando telemetría TLE de CelesTrak..."):
        sat_list = load_satellites(group)
except Exception as exc:  # red caída, formato inesperado...
    st.error(f"No se pudieron cargar los TLE del grupo '{group}': {exc}")
    st.stop()

if not sat_list:
    st.error(f"No hay datos de satélites disponibles para el grupo '{group}'.")
    st.info("CelesTrak puede limitar temporalmente las consultas. Prueba otro grupo o vuelve a intentarlo después.")
    st.stop()

fetched_at = sat_list[0].get("_tle_fetched_at")
if sat_list[0].get("_tle_stale") and fetched_at:
    age_days = (datetime.now(timezone.utc).timestamp() - fetched_at) / 86400
    if age_days > STALE_WARNING_DAYS:
        saved_at = datetime.fromtimestamp(fetched_at, timezone.utc)
        st.warning(
            f"Se usa una copia de respaldo de los TLE del {saved_at:%d/%m/%Y %H:%M} UTC "
            f"({age_days:.0f} días). Las predicciones pueden estar desactualizadas."
        )

sat_names = [s["name"] for s in sat_list]
default_idx = sat_names.index("ISS (ZARYA)") if "ISS (ZARYA)" in sat_names else 0
selected_name = st.sidebar.selectbox("Satélite", sat_names, index=default_idx)
tle = sat_list[sat_names.index(selected_name)]
NAME, LINE1, LINE2 = tle["name"], tle["line1"], tle["line2"]

# --- barra lateral: estación terrestre -------------------------------------------
_sidebar_section("02", "Segmento terrestre", "Estación terrestre", "GS")
with st.sidebar:
    location = streamlit_geolocation()

if location and location.get("latitude") is not None and location.get("longitude") is not None:
    signature = tuple(
        location.get(f)
        for f in ("latitude", "longitude", "altitude", "accuracy", "altitudeAccuracy", "heading", "speed")
    )
    if signature != st.session_state._gs_location_signature:
        st.session_state._gs_location_signature = signature
        st.session_state.gs_lat = float(location["latitude"])
        st.session_state.gs_lon = float(location["longitude"])
        if location.get("altitude") is not None:
            st.session_state.gs_alt = float(location["altitude"])
        st.session_state.gs_using_location = True
        st.sidebar.markdown(
            '<div class="gps-confirmation" role="status"><span class="gps-confirmation-icon" '
            'aria-hidden="true">✓</span><span>GPS detectado correctamente</span></div>',
            unsafe_allow_html=True,
        )

gs_lat = st.sidebar.number_input(
    "Latitud (°)", min_value=-90.0, max_value=90.0, step=0.01, format="%.4f",
    key="gs_lat", on_change=_mark_ground_station_manual,
)
gs_lon = st.sidebar.number_input(
    "Longitud (°)", min_value=-180.0, max_value=180.0, step=0.01, format="%.4f",
    key="gs_lon", on_change=_mark_ground_station_manual,
)
gs_alt = st.sidebar.number_input(
    "Altitud (m)", min_value=-500.0, max_value=9000.0, step=10.0, key="gs_alt",
    on_change=_mark_ground_station_manual,
)
min_el = st.sidebar.slider("Máscara de elevación (°)", 0, 30, 10, key="min_el_slider")
gs_lat, gs_lon, gs_alt, min_el = float(gs_lat), float(gs_lon), float(gs_alt), int(min_el)

# --- cálculos comunes -----------------------------------------------------------
now = datetime.now(timezone.utc)
try:
    propagator = get_propagator(NAME, LINE1, LINE2)
    state = propagator.get_current_state()
    passes = predict_passes_cached(NAME, LINE1, LINE2, gs_lat, gs_lon, gs_alt, min_el)
    look_now = get_predictor(NAME, LINE1, LINE2).current_look_angles(gs_lat, gs_lon, gs_alt)
except ValueError as exc:
    st.error(f"No se puede calcular {NAME}: {exc}")
    st.stop()

upcoming = [p for p in passes if p["los_time"] > now]
continuous = not upcoming and look_now["elevation"] >= min_el

# --- HUD -------------------------------------------------------------------------
with st.container(key="hud"):
    maps.render_hud(
        satellite=NAME,
        station=f"{gs_lat:.2f}°, {gs_lon:.2f}°",
        passes_ms=[
            [int(p["aos_time"].timestamp() * 1000), int(p["los_time"].timestamp() * 1000)]
            for p in upcoming[:5]
        ],
        continuous=bool(continuous),
        gps_using=bool(st.session_state.gs_using_location),
    )

selected_tab = st.segmented_control(
    "Pestañas", TABS, key="tab", on_change=_keep_tab, label_visibility="collapsed"
) or st.session_state._last_tab
st.session_state._last_tab = selected_tab


# --- pestañas --------------------------------------------------------------------
def telemetry_row(live: dict):
    cols = st.columns(4)
    cols[0].metric("Latitud sub-satélite", f"{live['latitude']:.4f}°")
    cols[1].metric("Longitud sub-satélite", f"{live['longitude']:.4f}°")
    cols[2].metric("Altitud orbital", f"{live['altitude_km']:.1f} km")
    cols[3].metric("Velocidad orbital", f"{live['speed_km_s']:.2f} km/s")


@st.fragment(run_every="10s")
def live_telemetry():
    telemetry_row(get_propagator(NAME, LINE1, LINE2).get_current_state())


def pass_label(index: int, p: dict) -> str:
    live = " · EN CURSO" if p["aos_time"] <= now < p["los_time"] else ""
    return f"{index + 1}. {p['aos_time']:%d/%m %H:%M} UTC · El máx {p['max_elevation']:.0f}°{live}"


def pass_table(rows: list):
    def fmt_dur(seconds):
        return f"{int(seconds // 60)}m {int(seconds % 60):02d}s"

    body = "".join(
        "<tr{cls}><td>{n}</td><td>{aos}</td><td>{az1:.0f}°</td><td>{el:.1f}°</td><td>{los}</td>"
        "<td>{az2:.0f}°</td><td>{dur}</td><td>{rng:,.0f}</td></tr>".format(
            cls=" class='next-pass'" if i == 0 else "",
            n=i + 1,
            aos=escape(p["aos_time"].strftime("%d/%m %H:%M:%S")),
            az1=p["aos_azimuth"],
            el=p["max_elevation"],
            los=escape(p["los_time"].strftime("%H:%M:%S")),
            az2=p["los_azimuth"],
            dur=fmt_dur(p["duration_seconds"]),
            rng=p["min_range_km"],
        )
        for i, p in enumerate(rows)
    )
    st.markdown(
        '<div class="pass-table-wrap"><table class="pass-table"><thead><tr>'
        "<th>#</th><th>AOS (UTC)</th><th>Az AOS</th><th>El máx</th><th>LOS (UTC)</th>"
        "<th>Az LOS</th><th>Duración</th><th>Dist. mín (km)</th></tr></thead>"
        f"<tbody>{body}</tbody></table></div>",
        unsafe_allow_html=True,
    )


@st.fragment
def pass_panel():
    st.subheader("Próximos pases")
    if not upcoming:
        if continuous:
            st.info(
                f"{NAME} es visible de forma continua desde la estación "
                f"(elevación {look_now['elevation']:.1f}°, azimut {look_now['azimuth']:.0f}°)."
            )
        else:
            st.info("No hay pases visibles en los próximos 3 días con los parámetros actuales.")
        return
    shown = upcoming[:40]
    pass_table(shown)
    if len(upcoming) > len(shown):
        st.caption(f"Mostrando los primeros {len(shown)} de {len(upcoming)} pases.")
    choice = st.selectbox(
        "Pase para el diagrama polar", range(len(shown)), format_func=lambda i: pass_label(i, shown[i]),
        key="skyplot_pass",
    )
    p = shown[choice]
    trajectory = pass_trajectory_cached(
        NAME, LINE1, LINE2, gs_lat, gs_lon, gs_alt, p["aos_time"], p["los_time"]
    )
    st.markdown("##### Skyplot — apuntamiento de antena")
    st.plotly_chart(charts.skyplot_figure(trajectory), width="stretch", config=charts.CONFIG)
    st.caption(
        f"AOS azimut {p['aos_azimuth']:.0f}° → culminación {p['max_elevation']:.1f}° "
        f"(az {p['max_el_azimuth']:.0f}°) → LOS azimut {p['los_azimuth']:.0f}°."
    )


@st.fragment
def link_panel():
    st.subheader("Link budget y Doppler")
    if not upcoming:
        st.info("Necesitas al menos un pase visible para calcular el enlace y el Doppler.")
        return
    shown = upcoming[:40]
    choice = st.selectbox(
        "Pase a analizar", range(len(shown)), format_func=lambda i: pass_label(i, shown[i]), key="link_pass"
    )
    p = shown[choice]

    with st.expander("Parámetros del enlace de bajada", expanded=True):
        c1, c2, c3 = st.columns(3)
        freq = c1.number_input("Frecuencia (MHz)", 1.0, 40000.0, 437.5, 0.1, format="%.3f", key="lb_f")
        tx_power = c1.number_input("Potencia Tx (dBW)", -30.0, 60.0, 7.0, 0.5, key="lb_p")
        tx_gain = c1.number_input("Ganancia antena Tx (dBi)", -10.0, 60.0, 0.0, 0.5, key="lb_gt")
        tx_loss = c2.number_input("Pérdidas Tx (dB)", 0.0, 30.0, 1.0, 0.5, key="lb_lt")
        rx_gain = c2.number_input("Ganancia antena Rx (dBi)", -10.0, 70.0, 12.0, 0.5, key="lb_gr")
        rx_loss = c2.number_input("Pérdidas Rx (dB)", 0.0, 30.0, 1.5, 0.5, key="lb_lr")
        tsys = c3.number_input("Tsys (K)", 10.0, 5000.0, 500.0, 10.0, key="lb_t")
        bandwidth = c3.number_input("Ancho de banda (kHz)", 0.1, 100000.0, 15.0, 1.0, key="lb_bw")
        bitrate = c3.number_input("Tasa de bits (kbps)", 0.1, 100000.0, 9.6, 0.1, key="lb_br")
        ebn0_req = c3.number_input("Eb/N0 requerido (dB)", 0.0, 30.0, 10.0, 0.5, key="lb_eb")

    trajectory = pass_trajectory_cached(
        NAME, LINE1, LINE2, gs_lat, gs_lon, gs_alt, p["aos_time"], p["los_time"]
    )
    calc = LinkBudgetCalculator(
        SatelliteTransmitter(freq, tx_power, tx_gain, tx_loss),
        GroundStationReceiver(rx_gain, tsys, bandwidth * 1e3, rx_loss, ebn0_req, bitrate * 1e3),
    )
    link = calc.evaluate_link(trajectory["range_km"].to_numpy())
    margin = link["link_margin_db"]
    doppler_khz = doppler_shift_hz(trajectory["range_rate_km_s"].to_numpy(), freq) / 1e3
    seconds = (trajectory["datetime"] - trajectory["datetime"].iloc[0]).dt.total_seconds().to_numpy()
    closed_pct = 100.0 * float(np.mean(margin >= 0))
    doppler_rate = float(np.max(np.abs(np.gradient(doppler_khz * 1e3, seconds))))

    m = st.columns(4)
    m[0].metric("Margen máximo", f"{margin.max():.1f} dB")
    m[1].metric("Margen mínimo", f"{margin.min():.1f} dB")
    m[2].metric("Enlace cerrado", f"{closed_pct:.0f} % del pase")
    m[3].metric("EIRP", f"{link['eirp_dbw']:.1f} dBW")
    m = st.columns(4)
    m[0].metric("Distancia mínima", f"{trajectory['range_km'].min():,.0f} km")
    m[1].metric("FSPL a mín.", f"{link['fspl_db'][np.argmin(trajectory['range_km'])]:.1f} dB")
    m[2].metric("Doppler máx.", f"±{np.abs(doppler_khz).max():.2f} kHz")
    m[3].metric("Máx. tasa Doppler", f"{doppler_rate:.0f} Hz/s")

    times = trajectory["datetime"]
    st.markdown("##### Margen de enlace durante el pase")
    st.plotly_chart(charts.margin_figure(times, margin), width="stretch", config=charts.CONFIG)
    st.markdown("##### Desplazamiento Doppler")
    st.plotly_chart(charts.doppler_figure(times, doppler_khz), width="stretch", config=charts.CONFIG)
    st.caption(
        "Doppler positivo al acercarse el satélite; pasa por cero en la culminación. "
        "El modelo usa FSPL + pérdidas fijas; no incluye atmósfera ni lluvia."
    )


if selected_tab == "Tracker 2D":
    st.markdown("##### Telemetría — ground track en vivo")
    live_telemetry()
    maps.render_tracker(ground_track_cached(NAME, LINE1, LINE2, 50), NAME, (gs_lat, gs_lon))

elif selected_tab == "Globo 3D":
    st.subheader(f"Órbita tridimensional — {NAME}")
    maps.render_globe(ground_track_cached(NAME, LINE1, LINE2, 50), (gs_lat, gs_lon))
    st.caption("Arrastra para girar el globo. El satélite (blanco) y la estación (ámbar) se actualizan en vivo.")

elif selected_tab == "Predicción de Pases":
    pass_panel()

else:
    link_panel()
