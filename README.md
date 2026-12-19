# SatLink Studio

Plataforma de seguimiento de satélites, predicción de pases sobre estaciones terrestres y cálculo de radioenlaces.

La interfaz es una aplicación web estática servida por FastAPI. La API usa Skyfield para propagar las órbitas y Vercel Python Functions para el despliegue.

## Funciones

- Seguimiento orbital con elementos TLE de CelesTrak.
- Globo 3D interactivo con la órbita y la trayectoria terrestre del satélite.
- Predicción de AOS, elevación máxima y LOS para una estación terrestre.
- Estimación de balance de enlace y desplazamiento Doppler con parámetros editables, disponible en la API (`GET /api/link-budget`) y en `src/satlink/core/link_budget.py`; la web ya no incluye una pantalla para ello.
- Búsqueda de satélites en catálogos grandes de CelesTrak.
- Sat-Radar: mapa global de todos los objetos de los grupos indexados, marcadores circulares por color, zoom fluido de hasta 14 niveles, capas de grupo que se pueden mostrar u ocultar por separado, búsqueda, selección y ficha orbital que se puede cerrar. Las posiciones se recalculan cada 10 segundos mediante propagación SGP4 de los TLE; no son mediciones GPS directas.
- Configuración manual de la estación y geolocalización desde el navegador.
- Diseño adaptable a escritorio y móvil.

## Ejecutar localmente

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
uvicorn index:app --reload
```

Abre <http://127.0.0.1:8000>.

## Desplegar en Vercel

1. Importa el repositorio en Vercel y deja el directorio raíz en `.`.
2. Vercel carga la aplicación FastAPI desde `index:app`, configurada en `pyproject.toml`, y toma las dependencias del mismo archivo.
3. Despliega el proyecto. No hace falta configurar variables de entorno.

El frontend está en `public/`; la API y el punto de entrada FastAPI están en `index.py`. Los cálculos orbitales existentes siguen en `src/satlink/core/`.

`GET /api/radar?group=all` devuelve la unión de `stations`, `starlink`, `geo` y `active` sin duplicar números NORAD. También acepta cualquiera de esos grupos por separado. Las posiciones van como filas (`fields` + `rows`) para reducir el tamaño de la respuesta; indica además cuándo se calcularon y si se recurrió a TLE de respaldo o faltó algún grupo.

Sat-Radar se dibuja con [MapLibre GL JS](https://maplibre.org/) (WebGL, alojado en `public/vendor/maplibre/` y cargado solo al abrir la pestaña). Los satélites son una única capa GeoJSON, así que el zoom y el desplazamiento los gestiona la GPU. La vista global usa las costas locales de `public/assets/world_110m_slim.geojson` (Natural Earth, sin peticiones de teselas); a partir de ~11× se superponen, oscurecidas en el navegador, las teselas de [OpenTopoMap](https://www.opentopomap.org/about) (OpenStreetMap y relieve SRTM), con atribución en el mapa. Si el proveedor no responde, se mantiene el mapa global. Puede abrirse una zona concreta con `?radarCenter=43.36,-5.67&radarZoom=128`.

## Desarrollo

Las pruebas del motor orbital están en `tests/` y se ejecutan con `pytest`.
