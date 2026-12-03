import pytest
from satlink.core.link_budget import SatelliteTransmitter, GroundStationReceiver, LinkBudgetCalculator

def test_fspl_calculation():
    # Para d = 1000 km y f = 437.5 MHz (UHF Cubesat habitual)
    # FSPL ≈ 32.44 + 20*log10(1000) + 20*log10(437.5) = 32.44 + 60 + 52.82 = 145.26 dB
    fspl = LinkBudgetCalculator.calculate_fspl(range_km=1000.0, frequency_mhz=437.5)
    assert pytest.approx(fspl, 0.1) == 145.26

def test_link_budget_evaluation():
    tx = SatelliteTransmitter(frequency_mhz=437.5, tx_power_dbw=0.0, tx_antenna_gain_dbi=2.15) # 1W en dipolo
    rx = GroundStationReceiver(rx_antenna_gain_dbi=12.0, system_noise_temp_k=300.0, bandwidth_hz=12500.0) # Yagi 12 dBi, 12.5 kHz
    
    calc = LinkBudgetCalculator(tx, rx)
    result = calc.evaluate_link(range_km=800.0)
    
    assert "received_power_dbw" in result
    assert "cn_ratio_db" in result
    assert "link_margin_db" in result
    assert result["link_margin_db"] > 0.0  # Con estos parámetros en 800 km el enlace debe cerrar con margen positivo

import numpy as np
import pytest

from satlink.core.link_budget import (
    GroundStationReceiver,
    LinkBudgetCalculator,
    SatelliteTransmitter,
    doppler_shift_hz,
)


def _calc(**rx):
    tx = SatelliteTransmitter(437.5, 7.0, 0.0)
    receiver = GroundStationReceiver(12.0, 500.0, 15e3, **rx)
    return LinkBudgetCalculator(tx, receiver)


def test_fspl_reference_value():
    assert LinkBudgetCalculator.calculate_fspl(1000, 1000) == pytest.approx(152.44, abs=0.01)


def test_fspl_vectorised():
    out = LinkBudgetCalculator.calculate_fspl(np.array([500.0, 1000.0]), 400.0)
    assert out[1] - out[0] == pytest.approx(6.02, abs=0.01)


@pytest.mark.parametrize("bad_range", [0, -5])
def test_fspl_rejects_non_positive_range(bad_range):
    with pytest.raises(ValueError):
        LinkBudgetCalculator.calculate_fspl(bad_range, 400.0)


def test_bit_rate_zero_is_an_error_not_silently_bandwidth():
    with pytest.raises(ValueError):
        _calc(bit_rate_bps=0).evaluate_link(1000.0)


def test_margin_decreases_with_distance():
    calc = _calc(bit_rate_bps=9600.0)
    near, far = calc.evaluate_link(500.0), calc.evaluate_link(2000.0)
    assert near["link_margin_db"] > far["link_margin_db"]


def test_doppler_sign_and_magnitude():
    # Acercándose a 7 km/s en 437.5 MHz: ≈ +10.2 kHz
    assert doppler_shift_hz(-7.0, 437.5) == pytest.approx(10216.0, rel=1e-3)
    assert doppler_shift_hz(7.0, 437.5) < 0
    assert doppler_shift_hz(0.0, 437.5) == 0
