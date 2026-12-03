# 🛰️ SatLink Studio

> **Open-Source Satellite Tracking & Ground Station Link Planning Platform**

**SatLink Studio** es una plataforma orientada a la ingeniería de telecomunicaciones y la mecánica orbital. Permite el seguimiento de satélites en tiempo real, la predicción de pases sobre estaciones terrestres (*AOS*, *TCA*, *LOS*), la generación de diagramas polares de apuntamiento (*Skyplots*) y el análisis de presupuestos de enlace (*Link Budget*).

---

## 🚀 Características Principales

- **Seguimiento Orbital en Tiempo Real:** Propagación SGP4 de alta precisión consumiendo elementos TLE (*Two-Line Element set*) actualizados desde CelesTrak.
- **Predicción de Pases (Topocéntrica):** Cálculo de momentos clave de visibilidad (*AOS - Acquisition of Signal*, *TCA - Time of Closest Approach*, *LOS - Loss of Signal*) sobre coordenadas personalizadas de la Estación Terrestre.
- **Visualización Interactiva:** mapa 2D con zoom/arrastre/pellizco, globo 3D con la órbita y la estación en vivo, y skyplot (diagrama polar) de cada pase.
- **Link Budget y Doppler:** balance de enlace de bajada (FSPL, EIRP, C/N, Eb/N0, margen) y desplazamiento Doppler a lo largo de cada pase.
- **Adaptado a móvil:** layout responsive, barra lateral plegable y gestos táctiles.
- **Arquitectura Modular (Python):** Diseñado siguiendo la estructura moderna `src/` layout, facilísimo de extender y probar.

---

## ▶️ Ejecución

```bash
pip install -e ".[dev]"
streamlit run src/satlink/ui/app.py
pytest
```

Sin conexión a CelesTrak se usa una copia de respaldo incluida en el paquete (aviso si tiene más de 3 días).

---

## 🛠️ Tech Stack

- **Lenguaje:** Python 3.10+
- **Mecánica Orbital:** Skyfield (SGP4)
- **Procesamiento de Datos:** NumPy, Pandas
- **Visualización:** Plotly, Streamlit
- **Testing:** Pytest

---

## 📁 Estructura del Repositorio

```text
satlink/
├── pyproject.toml              # Configuración del paquete y dependencias
├── src/
│   └── satlink/
│       ├── core/               # Motores astrodinámicos y de RF
│       │   ├── fetcher.py      # Cliente HTTP + caché de TLEs de CelesTrak
│       │   ├── propagator.py   # Propagación SGP4, ground track
│       │   ├── passes.py       # Pases, trayectoria AER y velocidad radial
│       │   └── link_budget.py  # FSPL, balance de enlace y Doppler
│       └── ui/
│           ├── app.py          # Orquestador del dashboard Streamlit
│           ├── components/     # maps.py (HUD, mapa 2D, globo 3D), charts.py (Plotly)
│           └── assets/         # style.css, *.js (canvas), mapas
└── tests/                      # Suite de pruebas con Pytest