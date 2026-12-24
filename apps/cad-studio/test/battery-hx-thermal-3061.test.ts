import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BATTERY_PACK_PRESETS,
  HX_PRESETS,
  resolveBatteryThermalSafety,
  runBatteryPackThermalCalc,
  runHeatExchangerLmtdCalc,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/batteryHxThermalPanelModel';

test('EV battery pack electro-thermal solver computes energy, heat rejection & runaway margin (#3061)', () => {
  const ev = runBatteryPackThermalCalc(BATTERY_PACK_PRESETS[0]);
  assert.ok(ev.packNominalVoltageV > 650, '192S NMC pack nominal voltage > 650V');
  assert.ok(ev.packEnergyKwh > 60);
  assert.ok(ev.totalPackHeatW > 500);
  assert.equal(ev.withinOperatingWindow, true);
  assert.ok(ev.thermalRunawayMarginC > 80);
});

test('ASME TEMA heat exchanger LMTD computes F-factor, required area & fouling margin (#3061)', () => {
  const shellTube = runHeatExchangerLmtdCalc(HX_PRESETS[0]);
  assert.ok(shellTube.correctionFactorF > 0.75 && shellTube.correctionFactorF <= 1.0);
  assert.equal(shellTube.meetsTemaFactorRule, true);
  assert.ok(shellTube.requiredAreaM2 > shellTube.cleanAreaM2);
  assert.ok(shellTube.foulingOverSurfacePercent > 5);

  const counter = runHeatExchangerLmtdCalc(HX_PRESETS[1]);
  assert.equal(counter.correctionFactorF, 1.0);
});

test('resolveBatteryThermalSafety flags Over-Temp when steadyStateMaxCellTempC exceeds chemistry limit (#1511)', () => {
  const ev = runBatteryPackThermalCalc(BATTERY_PACK_PRESETS[0]);
  const safety = resolveBatteryThermalSafety('nmc811', ev);
  // Default NMC811 preset reaches ~60.7 °C > 55 °C max operating limit; must NOT report Window Safe
  assert.ok(safety.maxCellTempC > 55, `Expected steady-state temp > 55 °C, got ${safety.maxCellTempC}`);
  assert.equal(safety.withinOperatingWindow, false);
  assert.ok(
    Math.abs(safety.runawayMarginC - (150 - safety.maxCellTempC)) < 1e-6,
    `Runaway margin must equal 150 - maxCellTempC (${150 - safety.maxCellTempC}), got ${safety.runawayMarginC}`,
  );
  assert.ok(safety.runawayMarginC < 95, 'Runaway margin must reflect ~89.3 °C, not stale transient 108 °C');
});
