"""Gráficos Plotly: skyplot, Doppler y balance de enlace."""

import plotly.graph_objects as go

_BG = "rgba(0,0,0,0)"
_FONT = dict(family="DM Mono, monospace", color="#c3d6e6", size=12)
_GRID = "rgba(103,212,255,0.14)"
CONFIG = {"displayModeBar": False, "responsive": True}


def _base(fig: go.Figure, height: int, **layout) -> go.Figure:
    fig.update_layout(
        height=height,
        paper_bgcolor=_BG,
        plot_bgcolor=_BG,
        font=_FONT,
        margin=dict(l=48, r=16, t=28, b=44),
        legend=dict(orientation="h", y=1.12, x=0),
        hoverlabel=dict(font=_FONT),
        **layout,
    )
    return fig


def skyplot_figure(trajectory) -> go.Figure:
    """Diagrama polar de apuntamiento: N arriba, el radio es 90° − elevación."""
    fig = go.Figure(
        go.Scatterpolar(
            theta=trajectory["azimuth"],
            r=90 - trajectory["elevation"],
            mode="lines+markers",
            line=dict(color="#67d4ff", width=3),
            marker=dict(size=4, color="#67d4ff"),
            customdata=trajectory[["elevation", "range_km"]],
            text=trajectory["datetime"].dt.strftime("%H:%M:%S UTC"),
            hovertemplate="%{text}<br>Az %{theta:.1f}°<br>El %{customdata[0]:.1f}°<br>%{customdata[1]:.0f} km<extra></extra>",
            showlegend=False,
        )
    )
    for index, label, color in ((0, "AOS", "#7ee3a8"), (-1, "LOS", "#ff6688")):
        fig.add_trace(
            go.Scatterpolar(
                theta=[trajectory["azimuth"].iloc[index]],
                r=[90 - trajectory["elevation"].iloc[index]],
                mode="markers+text",
                text=[label],
                textposition="top center",
                marker=dict(size=10, color=color),
                showlegend=False,
                hoverinfo="skip",
            )
        )
    fig.update_polars(
        bgcolor=_BG,
        radialaxis=dict(range=[0, 90], tickvals=[0, 30, 60, 90], ticktext=["90°", "60°", "30°", "0°"],
                        gridcolor=_GRID, linecolor=_GRID, angle=45, tickangle=-45),
        angularaxis=dict(direction="clockwise", rotation=90, gridcolor=_GRID, linecolor=_GRID,
                         tickvals=[0, 45, 90, 135, 180, 225, 270, 315],
                         ticktext=["N", "NE", "E", "SE", "S", "SO", "O", "NO"]),
    )
    return _base(fig, 420)


def _line_figure(x, series, ytitle: str, height: int = 320) -> go.Figure:
    fig = go.Figure()
    for name, values, color in series:
        fig.add_trace(go.Scatter(x=x, y=values, name=name, mode="lines", line=dict(color=color, width=2.5)))
    fig.update_xaxes(gridcolor=_GRID, zeroline=False, tickformat="%H:%M:%S")
    fig.update_yaxes(gridcolor=_GRID, zerolinecolor="rgba(103,212,255,0.3)", title=ytitle)
    return _base(fig, height, hovermode="x unified")


def doppler_figure(times, shift_khz) -> go.Figure:
    return _line_figure(times, [("Desplazamiento Doppler", shift_khz, "#ffc66d")], "Doppler (kHz)")


def margin_figure(times, margin_db, required_margin_db: float = 0.0) -> go.Figure:
    fig = _line_figure(times, [("Margen de enlace", margin_db, "#67d4ff")], "Margen (dB)")
    fig.add_hline(y=required_margin_db, line=dict(color="#ff6688", dash="dash", width=1.5))
    return fig
