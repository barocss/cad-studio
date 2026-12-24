/**
 * Official BaroCSS Studio SPI v3 Plugin Pack: CAE & Multiphysics Showcase (`barocss.studio.labs.cae-showcase`).
 *
 * Hosts all 26 opt-in specialty domain, multiphysics, mechanical calculator, and GPU showcase
 * workbenches strictly via dynamic `import()` factories so cold-boot impact stays 0 KB.
 */
import { createElement, type ComponentType } from 'react';
import {
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginV3,
  type LazyViewSpec,
} from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';

export interface CaeShowcaseLabViewProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean;
  readonly t?: (key: string, vars?: Record<string, string | number>) => string;
}

export type CaeShowcaseLabViewModule = {
  readonly default: ComponentType<CaeShowcaseLabViewProps>;
};

export const CAE_SHOWCASE_PLUGIN_PACK_ID = 'barocss.studio.labs.cae-showcase' as const;

export const CAE_SHOWCASE_LAB_IDS = Object.freeze([
  'assembly-kinematics',
  'additive-tpms-simp',
  'ecad-mcad-harness',
  'robotics-urdf-ik',
  'piping-hvac',
  'composite-ply-draping',
  'bim-ergo-twin',
  'gpu-physics-xr',
  'engineering-calculators',
  'space-frame-dsm',
  'shrink-fit-vessel',
  'battery-hx-thermal',
  'rotor-vibration',
  'aero-acoustics',
  'contact-springs',
  'optics-photonics',
  'precision-drives',
  'power-vacuum',
  'thermal-ultrasonic',
  'fluid-hvac',
  'brakes-clutches',
  'magnetic-piezo',
  'linkages-hoists',
  'steel-viv',
  'mounts-seals',
  'girders-cfs',
] as const);

export type CaeShowcaseLabId = (typeof CAE_SHOWCASE_LAB_IDS)[number];

function caeShowcaseLabView(
  id: CaeShowcaseLabId,
  label: string,
  order: number,
  load: () => Promise<CaeShowcaseLabViewModule>,
): LazyViewSpec {
  return Object.freeze({
    id,
    slot: 'inspector' as const,
    label,
    order,
    channel: 'lab' as const,
    load: async () => {
      const [{ default: Panel }, { LabLocaleProvider }] = await Promise.all([
        load(),
        import('./ui/labI18n'),
      ]);
      const LocalizedLabPanel: ComponentType<CaeShowcaseLabViewProps> = (props) =>
        createElement(LabLocaleProvider, { t: props.t, children: createElement(Panel, props) });
      return { default: LocalizedLabPanel };
    },
  });
}

/**
 * All 26 CAE & Multiphysics Showcase lazy views (zero static panel imports).
 */
export const CAE_SHOWCASE_LAB_VIEWS_V3: readonly LazyViewSpec[] = Object.freeze([
  caeShowcaseLabView('assembly-kinematics', 'Assembly Kinematics', 1, () =>
    import('./ui/AssemblyKinematicsLabPanel').then(m => ({ default: m.AssemblyKinematicsLabPanel })),
  ),
  caeShowcaseLabView('additive-tpms-simp', 'Additive TPMS & SIMP', 5, () =>
    import('./ui/AdditiveTpmsSimpLabPanel').then(m => ({ default: m.AdditiveTpmsSimpLabPanel })),
  ),
  caeShowcaseLabView('ecad-mcad-harness', 'ECAD / MCAD Harness', 6, () =>
    import('./ui/EcadMcadHarnessLabPanel').then(m => ({ default: m.EcadMcadHarnessLabPanel })),
  ),
  caeShowcaseLabView('robotics-urdf-ik', 'Robotics URDF & IK', 7, () =>
    import('./ui/RoboticsUrdfIkLabPanel').then(m => ({ default: m.RoboticsUrdfIkLabPanel })),
  ),
  caeShowcaseLabView('piping-hvac', 'Piping & HVAC', 11, () =>
    import('./ui/PipingHvacLabPanel').then(m => ({ default: m.PipingHvacLabPanel })),
  ),
  caeShowcaseLabView('composite-ply-draping', 'Composite Ply Draping', 13, () =>
    import('./ui/CompositePlyDrapingLabPanel').then(m => ({ default: m.CompositePlyDrapingLabPanel })),
  ),
  caeShowcaseLabView('bim-ergo-twin', 'BIM / Ergo Twin', 14, () =>
    import('./ui/BimErgoTwinLabPanel').then(m => ({ default: m.BimErgoTwinLabPanel })),
  ),
  caeShowcaseLabView('gpu-physics-xr', 'GPU Physics & XR', 18, () =>
    import('./ui/GpuEngineShowcaseLabPanel').then(m => ({ default: m.GpuEngineShowcaseLabPanel })),
  ),
  caeShowcaseLabView('engineering-calculators', 'Engineering Calculators', 20, () =>
    import('./ui/EngineeringCalculatorsLabPanel').then(m => ({ default: m.EngineeringCalculatorsLabPanel })),
  ),
  caeShowcaseLabView('space-frame-dsm', 'Space Frame DSM', 21, () =>
    import('./ui/SpaceFrameDsmLabPanel').then(m => ({ default: m.SpaceFrameDsmLabPanel })),
  ),
  caeShowcaseLabView('shrink-fit-vessel', 'Shrink Fit & Vessel', 22, () =>
    import('./ui/ShrinkFitVesselLabPanel').then(m => ({ default: m.ShrinkFitVesselLabPanel })),
  ),
  caeShowcaseLabView('battery-hx-thermal', 'Battery HX Thermal', 23, () =>
    import('./ui/BatteryHxThermalLabPanel').then(m => ({ default: m.BatteryHxThermalLabPanel })),
  ),
  caeShowcaseLabView('rotor-vibration', 'Rotor Vibration', 24, () =>
    import('./ui/RotorVibrationLabPanel').then(m => ({ default: m.RotorVibrationLabPanel })),
  ),
  caeShowcaseLabView('aero-acoustics', 'Aero Acoustics', 25, () =>
    import('./ui/AeroAcousticsLabPanel').then(m => ({ default: m.AeroAcousticsLabPanel })),
  ),
  caeShowcaseLabView('contact-springs', 'Contact & Springs', 26, () =>
    import('./ui/ContactSpringsLabPanel').then(m => ({ default: m.ContactSpringsLabPanel })),
  ),
  caeShowcaseLabView('optics-photonics', 'Optics & Photonics', 27, () =>
    import('./ui/OpticsPhotonicsLabPanel').then(m => ({ default: m.OpticsPhotonicsLabPanel })),
  ),
  caeShowcaseLabView('precision-drives', 'Precision Drives', 28, () =>
    import('./ui/PrecisionDrivesLabPanel').then(m => ({ default: m.PrecisionDrivesLabPanel })),
  ),
  caeShowcaseLabView('power-vacuum', 'Power & Vacuum', 29, () =>
    import('./ui/PowerVacuumLabPanel').then(m => ({ default: m.PowerVacuumLabPanel })),
  ),
  caeShowcaseLabView('thermal-ultrasonic', 'Thermal & Ultrasonic', 30, () =>
    import('./ui/ThermalUltrasonicLabPanel').then(m => ({ default: m.ThermalUltrasonicLabPanel })),
  ),
  caeShowcaseLabView('fluid-hvac', 'Fluid HVAC', 31, () =>
    import('./ui/FluidHvacLabPanel').then(m => ({ default: m.FluidHvacLabPanel })),
  ),
  caeShowcaseLabView('brakes-clutches', 'Brakes & Clutches', 32, () =>
    import('./ui/BrakesClutchesLabPanel').then(m => ({ default: m.BrakesClutchesLabPanel })),
  ),
  caeShowcaseLabView('magnetic-piezo', 'Magnetic & Piezo', 33, () =>
    import('./ui/MagneticPiezoLabPanel').then(m => ({ default: m.MagneticPiezoLabPanel })),
  ),
  caeShowcaseLabView('linkages-hoists', 'Linkages & Hoists', 34, () =>
    import('./ui/LinkagesHoistsLabPanel').then(m => ({ default: m.LinkagesHoistsLabPanel })),
  ),
  caeShowcaseLabView('steel-viv', 'Steel VIV', 35, () =>
    import('./ui/SteelVivLabPanel').then(m => ({ default: m.SteelVivLabPanel })),
  ),
  caeShowcaseLabView('mounts-seals', 'Mounts & Seals', 36, () =>
    import('./ui/MountsSealsLabPanel').then(m => ({ default: m.MountsSealsLabPanel })),
  ),
  caeShowcaseLabView('girders-cfs', 'Girders & CFS', 37, () =>
    import('./ui/GirdersCfsLabPanel').then(m => ({ default: m.GirdersCfsLabPanel })),
  ),
]);

/** Official `CadPluginV3` pack descriptor for the 26 CAE & Multiphysics Showcase Labs. */
export const STUDIO_CAE_SHOWCASE_LABS_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: CAE_SHOWCASE_PLUGIN_PACK_ID,
  name: 'BaroCSS CAE & Multiphysics Showcase',
  version: '0.5.15',
  channel: 'lab',
  description: '26 opt-in specialty domain, multiphysics, mechanical calculator, and GPU showcase workbenches.',
  author: 'BaroCSS',
  contributes: {
    views: CAE_SHOWCASE_LAB_VIEWS_V3,
  },
});
