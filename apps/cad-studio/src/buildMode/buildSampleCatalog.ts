import type { StudioMessageKey } from '../i18n/studioI18n';

export type BuildSampleId =
  | 'aircraft-carrier'
  | 'hypercar-coupe'
  | 'robot-arm-6dof'
  | 'right-angle-cam-gearbox'
  | 'snapfit-handheld-enclosure'
  | 'louvered-rack-chassis'
  | 'precision-leadscrew-stage'
  | 'epicyclic-gearbox'
  | 'turbo-impeller'
  | 'winter-garden'
  | 'planetary-manifold'
  | 'laptop-stand'
  | 'ceramic-carafe'
  | 'gear-wheel'
  | 'drone-frame'
  | 'watch-case'
  | 'coil-damper'
  | 'engraved-enclosure'
  | 'modular-rover'
  | 'aerodynamic-subd-fairing'
  | 'welded-steel-gantry';

export interface BuildSampleItem {
  readonly id: BuildSampleId;
  readonly icon: string;
  readonly titleKey: StudioMessageKey;
  readonly tagsKey: StudioMessageKey;
  readonly promptKey: StudioMessageKey;
  readonly barocadSource: string;
}

export const BUILD_SAMPLE_CATALOG: readonly BuildSampleItem[] = [
  {
    id: 'aircraft-carrier',
    icon: 'waves',
    titleKey: 'buildMode.sample.aircraftCarrier.title',
    tagsKey: 'buildMode.sample.aircraftCarrier.tags',
    promptKey: 'buildMode.sample.aircraftCarrier.prompt',
    barocadSource: `param hull_len = 480 [380..600]
param deck_beam = 112 [88..140]
param hull_h = 26 [20..34]

let half_len = hull_len / 2
let stbd_y = -deck_beam * 50 / 112
let port_y = stbd_y + deck_beam
let notch_y = stbd_y + 19
let deck_z = hull_h + 3.2
let island_x = -52
let island_y = stbd_y + 10
let elev_x = 30
let elev_y = stbd_y + 8.5

material naval_hull base="#475569" metalness=0.16 roughness=0.42 clearcoat=0.22
material nonskid_deck base="#1e293b" metalness=0.08 roughness=0.74
material runway_mark base="#e2e8f0" metalness=0.08 roughness=0.48
material island_stealth base="#64748b" metalness=0.18 roughness=0.38 clearcoat=0.24
material radome_white base="#f1f5f9" metalness=0.08 roughness=0.26 clearcoat=0.42
material prop_bronze base="#d97706" metalness=0.88 roughness=0.24
material airwing_grey base="#94a3b8" metalness=0.18 roughness=0.34 clearcoat=0.28
material canopy_tint base="#0ea5e9" metalness=0.12 roughness=0.14 clearcoat=0.55

render:
  look dark-rim
  exposure 1.15
  rim 0.92
  roughness 0.28
  camera iso

part carrier_hull material=naval_hull:
  sketch s_keel on xy at=[0, 0, 0]:
    spline [[half_len*0.90, 0], [half_len*0.50, deck_beam*0.134], [-half_len*0.46, deck_beam*0.152], [-half_len*0.88, deck_beam*0.080], [-half_len*0.93, 0], [-half_len*0.88, -deck_beam*0.080], [-half_len*0.46, -deck_beam*0.152], [half_len*0.50, -deck_beam*0.134]]
  sketch s_mid on xy at=[0, 0, hull_h * 14 / 26]:
    spline [[half_len*0.94, 0], [half_len*0.53, deck_beam*0.188], [-half_len*0.48, deck_beam*0.205], [-half_len*0.91, deck_beam*0.125], [-half_len*0.96, 0], [-half_len*0.91, -deck_beam*0.125], [-half_len*0.48, -deck_beam*0.205], [half_len*0.53, -deck_beam*0.188]]
  sketch s_hangar on xy at=[0, 0, hull_h]:
    spline [[half_len*0.98, 0], [half_len*0.56, deck_beam*0.232], [-half_len*0.50, deck_beam*0.250], [-half_len*0.93, deck_beam*0.170], [-half_len*0.98, 0], [-half_len*0.93, -deck_beam*0.170], [-half_len*0.50, -deck_beam*0.250], [half_len*0.56, -deck_beam*0.232]]
  loft main_hull from [s_keel, s_mid, s_hangar] smooth=true
  cylinder shaft_port r=1.8 h=44 axis=x at=[-half_len*0.76, 11, 4.5]
  mirror shaft_stbd from shaft_port across xz
  cone prop_pod_port r1=3.6 r2=1.6 h=13 axis=x at=[-half_len*0.88, 11, 4.5] material=prop_bronze
  mirror prop_pod_stbd from prop_pod_port across xz

part flight_deck material=nonskid_deck:
  sketch deck_sk on xy at=[0, 0, hull_h]:
    polygon [[half_len, -17], [half_len, 17], [half_len*0.52, port_y - 16], [6, port_y], [-34, port_y], [-half_len*0.80, port_y - 10], [-half_len, 22], [-half_len, -26], [-half_len*0.52, stbd_y], [-8, stbd_y], [6, notch_y], [54, notch_y], [68, stbd_y + 4], [half_len*0.64, stbd_y + 16]] corner_r=6
  extrude deck_slab from deck_sk depth=3.2
  box angled_runway size=[hull_len*0.66, 7.5, 0.5] at=[-28, port_y*0.29, deck_z + 0.25] rot=[0, 0, -8.5] material=runway_mark
  box bow_cat_track size=[hull_len*0.34, 2.2, 0.5] at=[half_len*0.54, -7, deck_z + 0.25] material=runway_mark
  box bow_plaque size=[26, 22, 0.8] at=[half_len - 28, 0, deck_z + 0.4]
  emboss bow_plaque text="77" depth=0.7 size=10 face=top

part island_tower material=island_stealth:
  box island_base size=[50, 14, 11] at=[island_x, island_y, deck_z + 5.5]
  chamfer island_base d=1.2 edges=top
  box pri_fly_bridge size=[32, 18, 5.5] at=[island_x + 4, island_y + 1, deck_z + 13.75]
  box radar_house size=[20, 11, 7.5] at=[island_x - 2, island_y, deck_z + 20.25]
  strut mast_fl from=[island_x + 4, island_y + 3.8, deck_z + 24] to=[island_x - 0.2, island_y + 1.4, deck_z + 39] r=1.0 wall=0.35
  strut mast_fr from=[island_x + 4, island_y - 3.8, deck_z + 24] to=[island_x - 0.2, island_y - 1.4, deck_z + 39] r=1.0 wall=0.35
  strut mast_rl from=[island_x - 8, island_y + 3.8, deck_z + 24] to=[island_x - 3.8, island_y + 1.4, deck_z + 39] r=1.0 wall=0.35
  strut mast_rr from=[island_x - 8, island_y - 3.8, deck_z + 24] to=[island_x - 3.8, island_y - 1.4, deck_z + 39] r=1.0 wall=0.35
  cylinder mast_head r=5.4 h=1.8 axis=z at=[island_x - 2, island_y, deck_z + 39.8]
  dome phased_radome r=5.0 wall=1.1 at=[island_x - 2, island_y, deck_z + 40.7] material=radome_white
  dome satcom_radome r=3.4 wall=0.8 at=[island_x - 18, island_y, deck_z + 11] material=radome_white

part deck_elevator material=nonskid_deck:
  box elev_deck size=[34, 15, 2.2] at=[elev_x, elev_y, deck_z - 1.1]
  strut elev_truss_f from=[elev_x + 11, elev_y + 5.5, deck_z - 5.2] to=[elev_x + 11, elev_y - 5.5, deck_z - 2.2] r=0.9 wall=0.3
  strut elev_truss_r from=[elev_x - 11, elev_y + 5.5, deck_z - 5.2] to=[elev_x - 11, elev_y - 5.5, deck_z - 2.2] r=0.9 wall=0.3
  box safety_bar size=[32, 1.2, 1.2] at=[elev_x, elev_y - 6.8, deck_z + 0.6] material=runway_mark

part jet_airframe material=airwing_grey:
  sketch wing_sk on xy at=[0, 0, 1.1]:
    polygon [[11.0, 0], [3.5, 2.2], [-4.8, 7.6], [-9.2, 7.6], [-9.2, -7.6], [-4.8, -7.6], [3.5, -2.2]] corner_r=1.5
  extrude delta_wing from wing_sk depth=1.1
  cone fuselage_nose r1=1.8 r2=0.55 h=20 axis=x at=[0.5, 0, 1.9]

part jet_tail_pack material=airwing_grey:
  box fin_port size=[4.2, 0.7, 3.2] at=[-7.6, 2.1, 3.4] rot=[18, 0, 0]
  mirror fin_stbd from fin_port across xz
  box canopy_bubble size=[5.4, 1.6, 1.3] at=[3.0, 0, 3.0] material=canopy_tint

subassembly carrier_jet:
  place jet_airframe as airframe
  place jet_tail_pack as tail_pack

repeat 4 linear step=[-36, 0, 0]:
  place carrier_jet as airwing_jet at=[half_len*0.66, stbd_y*0.36, deck_z]

place carrier_jet as deck_elevator_jet at=[elev_x, elev_y + 0.3, deck_z]

mate elevator_lift slider carrier_hull deck_elevator axis=z limits=[-12, 0]

study flight_deck_load:
  material steel
  fix bottom
  load 450 on top dir=[0, 0, -1]

check hull_len >= deck_beam * 2.7
check deck_beam >= 88`,
  },
  {
    id: 'hypercar-coupe',
    icon: 'fast_forward',
    titleKey: 'buildMode.sample.hypercarCoupe.title',
    tagsKey: 'buildMode.sample.hypercarCoupe.tags',
    promptKey: 'buildMode.sample.hypercarCoupe.prompt',
    barocadSource: `param body_len = 220 [180..260]
param body_w = 104 [86..124]
param wheelbase = 128 [108..154]
param wheel_r = 18 [14..22]
param wheel_w = 13 [10..17]
param wing_h = 46 [36..58]

let half_len = body_len / 2
let half_w = body_w / 2
let half_wb = wheelbase / 2
let track_y = half_w - wheel_w / 2 - 1.5
let arch_r = wheel_r + 3.0
let arch_cut_w = wheel_w + 14

material hero_blue base="#0b3d91" metalness=0.14 roughness=0.22 clearcoat=0.48
material aero_carbon base="#2c374b" metalness=0.18 roughness=0.32 clearcoat=0.34 finish=carbon_weave finish_scale=2.4 finish_strength=0.60
material tire_rubber base="#242a36" metalness=0.06 roughness=0.76
material brushed_alloy base="#d1d5db" metalness=0.90 roughness=0.20 finish=brushed_metal finish_scale=0.55 finish_strength=0.85 finish_axis=x
material rotor_steel base="#94a3b8" metalness=0.88 roughness=0.28 finish=brushed_metal finish_scale=0.45 finish_strength=0.78 finish_axis=y
material caliper_red base="#dc2626" metalness=0.12 roughness=0.28 clearcoat=0.40
material glass_tint base="#0f172a" metalness=0.04 roughness=0.06 opacity=0.46 transmission=0.72 ior=1.52 film=0.30 clearcoat=0.58
material tail_led base="#ef4444" metalness=0.10 roughness=0.20 emissive="#ef4444"
material head_led base="#e0f2fe" metalness=0.10 roughness=0.14 emissive="#bae6fd"

render:
  look dark-rim
  exposure 1.15
  rim 0.94
  roughness 0.22
  camera iso

part aero_chassis material=hero_blue:
  sketch s_tail on yz at=[-half_len + 4, 0, 21]:
    ellipse rx=half_w*0.72 ry=13
  sketch s_rear on yz at=[-half_wb, 0, 26]:
    ellipse rx=half_w*1.02 ry=19
  sketch s_mid on yz at=[0, 0, 23]:
    ellipse rx=half_w*0.92 ry=17
  sketch s_front on yz at=[half_wb, 0, 21]:
    ellipse rx=half_w*0.98 ry=16
  sketch s_nose on yz at=[half_len - 4, 0, 12]:
    ellipse rx=half_w*0.58 ry=9
  loft main_body from [s_tail, s_rear, s_mid, s_front, s_nose] smooth=true
  cylinder arch_fl r=arch_r h=arch_cut_w axis=y at=[half_wb, track_y + 3, wheel_r]
  cylinder arch_fr r=arch_r h=arch_cut_w axis=y at=[half_wb, -track_y - 3, wheel_r]
  cylinder arch_rl r=arch_r h=arch_cut_w axis=y at=[-half_wb, track_y + 3, wheel_r]
  cylinder arch_rr r=arch_r h=arch_cut_w axis=y at=[-half_wb, -track_y - 3, wheel_r]
  subtract main_body arch_fl
  subtract main_body arch_fr
  subtract main_body arch_rl
  subtract main_body arch_rr
  box underfloor size=[body_len*0.84, body_w*0.64, 4.5] at=[0, 0, 10.5] material=aero_carbon
  box front_splitter size=[20, body_w*0.92, 3.0] at=[half_len - 8, 0, 8.8] material=aero_carbon
  box rear_diffuser size=[22, body_w*0.82, 7.0] at=[-half_len + 12, 0, 12.0] material=aero_carbon
  box horseshoe_outer size=[4.0, 26, 13] at=[half_len - 4, 0, 14] material=brushed_alloy
  box horseshoe_inner size=[4.6, 19, 9.5] at=[half_len - 3.6, 0, 13.5] material=aero_carbon
  box head_l size=[8, 13, 2.0] at=[half_len - 14, half_w*0.54, 18.0] rot=[0, 14, -18] material=head_led
  mirror head_r from head_l across xz
  box side_blade_l size=[52, 1.4, 9] at=[-2, half_w*0.84, 23] rot=[0, -4, 0] material=brushed_alloy
  mirror side_blade_r from side_blade_l across xz
  box tail_bar size=[4.0, body_w*0.72, 2.4] at=[-half_len + 4, 0, 25] material=tail_led
  cylinder exhaust_l1 r=3.2 h=10 axis=x at=[-half_len + 2, 10, 13.5] material=brushed_alloy
  cylinder exhaust_l2 r=3.2 h=10 axis=x at=[-half_len + 2, 18, 13.5] material=brushed_alloy
  mirror exhaust_r1 from exhaust_l1 across xz
  mirror exhaust_r2 from exhaust_l2 across xz

part greenhouse material=glass_tint:
  sketch g_rear on yz at=[-52, 0, 37]:
    ellipse rx=half_w*0.48 ry=6
  sketch g_peak on yz at=[2, 0, 42]:
    ellipse rx=half_w*0.56 ry=12
  sketch g_front on yz at=[38, 0, 32]:
    ellipse rx=half_w*0.64 ry=7
  loft canopy from [g_rear, g_peak, g_front] smooth=true

part active_wing material=aero_carbon:
  box wing_blade size=[22, body_w*0.90, 2.8] at=[-half_len + 16, 0, wing_h] rot=[0, -8, 0]
  box wing_end_l size=[24, 2.0, 9.5] at=[-half_len + 16, body_w*0.45, wing_h - 1.5]
  mirror wing_end_r from wing_end_l across xz
  strut wing_pylon_l from=[-half_len + 18, 16, 30] to=[-half_len + 16, 16, wing_h - 1.0] size=[5, 2.6] wall=0.8 material=brushed_alloy
  mirror wing_pylon_r from wing_pylon_l across xz

part wheel_rim material=brushed_alloy:
  cylinder rim_outer r=wheel_r*0.72 h=wheel_w + 0.4 axis=y
  cylinder rim_inner r=wheel_r*0.60 h=wheel_w + 4.0 axis=y
  subtract rim_outer rim_inner
  cylinder hub_cap r=wheel_r*0.18 h=2.8 axis=y at=[0, wheel_w*0.32, 0] material=hero_blue
  box spoke_seed size=[wheel_r*1.26, 2.2, 2.4] at=[0, wheel_w*0.30, 0]
  pattern spokes from spoke_seed circular count=5 axis=y

part wheel_assembly:
  cylinder tire_outer r=wheel_r h=wheel_w axis=y material=tire_rubber
  cylinder tire_bore r=wheel_r*0.72 h=wheel_w + 4.0 axis=y material=tire_rubber
  subtract tire_outer tire_bore
  cylinder rotor r=wheel_r*0.52 h=2.2 axis=y at=[0, -1.2, 0] material=rotor_steel
  box caliper size=[6.5, 4.4, 9.5] at=[wheel_r*0.36, -0.4, 2.5] material=caliper_red

subassembly wheel_unit:
  place wheel_assembly as core
  place wheel_rim as rim

place wheel_unit as wheel_fl at=[half_wb, track_y, wheel_r]
place wheel_unit as wheel_fr at=[half_wb, -track_y, wheel_r] rot=[0, 0, 180]
place wheel_unit as wheel_rl at=[-half_wb, track_y, wheel_r]
place wheel_unit as wheel_rr at=[-half_wb, -track_y, wheel_r] rot=[0, 0, 180]

mate axle_fl revolute aero_chassis wheel_fl axis=y at=[half_wb, track_y, wheel_r] limits=[-180, 180]
mate axle_fr revolute aero_chassis wheel_fr axis=y at=[half_wb, -track_y, wheel_r] limits=[-180, 180]
mate axle_rl revolute aero_chassis wheel_rl axis=y at=[-half_wb, track_y, wheel_r] limits=[-180, 180]
mate axle_rr revolute aero_chassis wheel_rr axis=y at=[-half_wb, -track_y, wheel_r] limits=[-180, 180]
mate wing_deploy slider aero_chassis active_wing axis=z limits=[0, 12]

study aero_downforce:
  material carbon
  fix bottom
  load 260 on top dir=[0, 0, -1]

check body_len > wheelbase * 1.4
check wheel_r * 2 < body_w * 0.45`,
  },
  {
    id: 'robot-arm-6dof',
    icon: 'precision_manufacturing',
    titleKey: 'buildMode.sample.robotArm6dof.title',
    tagsKey: 'buildMode.sample.robotArm6dof.tags',
    promptKey: 'buildMode.sample.robotArm6dof.prompt',
    barocadSource: `param base_r = 46 [36..58]
param shoulder_z = 54 [44..68]
param lower_len = 108 [84..140]
param upper_len = 94 [70..124]
param jaw_gap = 10 [2..20]

let elbow_x = -24
let elbow_z = shoulder_z + lower_len - 4
let wrist_x = elbow_x + upper_len * 0.86
let wrist_z = elbow_z + upper_len * 0.36
let bolt_r = base_r - 8

material robo_white base="#eef2f6" metalness=0.10 roughness=0.28 clearcoat=0.40
material robo_slate base="#1e293b" metalness=0.78 roughness=0.34 finish=bead_blasted finish_scale=0.32 finish_strength=0.62
material robo_orange base="#ea580c" metalness=0.12 roughness=0.30 clearcoat=0.38
material robo_chrome base="#e2e8f0" metalness=0.92 roughness=0.18 finish=brushed_metal finish_scale=0.55 finish_strength=0.84 finish_axis=x

render:
  look dark-rim
  exposure 1.14
  rim 0.92
  roughness 0.24
  camera iso

part pedestal_base material=robo_slate:
  cylinder base_flange r=base_r h=12 axis=z at=[0, 0, 6]
  chamfer base_flange d=1.5 edges=top
  cylinder base_collar r=base_r*0.72 h=4.5 axis=z at=[0, 0, 14.25]

part flange_bolt material=robo_chrome:
  cylinder cap_bolt r=3.2 h=4.5 axis=z at=[bolt_r, 0, 14]

part waist_turret material=robo_white:
  cylinder waist_drum r=base_r*0.64 h=17 axis=z at=[0, 0, 30]
  cylinder turret_ring r=base_r*0.69 h=4 axis=z at=[0, 0, 20] material=robo_orange
  box cheek_l size=[28, 8, 28] at=[0, 18.5, shoulder_z - 6]
  mirror cheek_r from cheek_l across xz
  cylinder j2_servo_cap r=12 h=8 axis=y at=[0, 26.5, shoulder_z] material=robo_orange

part lower_arm material=robo_white:
  cylinder shoulder_drum r=12 h=26 axis=y at=[0, 0, shoulder_z] material=robo_slate
  strut boom_l from=[0, 9.5, shoulder_z] to=[elbow_x, 9.5, elbow_z] size=[16, 6] wall=2.0
  mirror boom_r from boom_l across xz
  box arm_rib_mid size=[14, 13, 10] at=[elbow_x*0.5, 0, (shoulder_z + elbow_z)*0.5] material=robo_slate
  cylinder cable_gland_lower r=3.6 h=5 axis=z at=[elbow_x*0.5, 6.5, (shoulder_z + elbow_z)*0.5 + 5.5] material=robo_slate
  cylinder elbow_drum r=10.5 h=22 axis=y at=[elbow_x, 0, elbow_z] material=robo_orange

part elbow_forearm material=robo_white:
  box counterweight size=[20, 20, 18] at=[elbow_x - 22.5, 0, elbow_z + 2] material=robo_slate
  strut forearm_boom from=[elbow_x + 12, 0, elbow_z + 5] to=[wrist_x - 11, 0, wrist_z - 4.5] size=[15, 15] wall=2.2
  cylinder cable_gland_elbow r=3.6 h=5 axis=z at=[elbow_x - 18, 6, elbow_z + 11.5] material=robo_slate
  cylinder wrist_servo r=9 h=18 axis=y at=[wrist_x, 0, wrist_z] material=robo_orange

part wrist_head material=robo_slate:
  cylinder tool_flange r=11 h=10 axis=x at=[wrist_x + 15.5, 0, wrist_z] material=robo_chrome
  box gripper_body size=[12, 34, 18] at=[wrist_x + 27.5, 0, wrist_z]

part gripper_jaw_left material=robo_chrome:
  box finger_l size=[28, 5, 11] at=[wrist_x + 49, jaw_gap + 2.5, wrist_z]
  box pad_l size=[10, 3, 12] at=[wrist_x + 58, jaw_gap - 0.5, wrist_z] material=robo_orange

part gripper_jaw_right material=robo_chrome:
  box finger_r size=[28, 5, 11] at=[wrist_x + 49, -jaw_gap - 2.5, wrist_z]
  box pad_r size=[10, 3, 12] at=[wrist_x + 58, -jaw_gap + 0.5, wrist_z] material=robo_orange

flex_pipe elbow_cable from=lower_arm[elbow_x*0.5, 6.5, (shoulder_z + elbow_z)*0.5 + 5.5] to=elbow_forearm[elbow_x - 18, 6, elbow_z + 11.5] r=2.2 sag=2 length=80 dir_from=[0.57, 0, 0.82] dir_to=[-1, 0, 0] material=robo_slate

repeat 6 circular axis=z:
  place flange_bolt as base_bolt

mate j1_base revolute pedestal_base waist_turret axis=z at=[0, 0, 18] limits=[-180, 180]
mate j2_shoulder revolute waist_turret lower_arm axis=y at=[0, 0, shoulder_z] limits=[-90, 90]
mate j3_elbow revolute lower_arm elbow_forearm axis=y at=[elbow_x, 0, elbow_z] limits=[-120, 120]
mate j4_wrist revolute elbow_forearm wrist_head axis=y at=[wrist_x, 0, wrist_z] limits=[-90, 90]
mate gripper_left slider wrist_head gripper_jaw_left axis=y limits=[-8, 8]
mate gripper_right fastened wrist_head gripper_jaw_right

study payload_tip_load:
  material aluminum
  fix bottom
  load 120 on top dir=[0, 0, -1]

check lower_len + upper_len >= 150
check jaw_gap >= 2`,
  },
  {
    id: 'right-angle-cam-gearbox',
    icon: 'settings',
    titleKey: 'buildMode.sample.rightAngleCamGearbox.title',
    tagsKey: 'buildMode.sample.rightAngleCamGearbox.tags',
    promptKey: 'buildMode.sample.rightAngleCamGearbox.prompt',
    barocadSource: `param bevel_teeth = 16 [12..24]
param worm_teeth = 24 [20..34]
param mod = 2.0 [1.5..3.0]
param cam_lift = 8 [4..14]

let bevel_pitch_r = bevel_teeth * mod / 2
let worm_pitch_r = worm_teeth * mod / 2
let worm_d1 = 18

material housing_slate base="#334155" metalness=0.74 roughness=0.40 finish=cast_grain finish_scale=1.2 finish_strength=0.72
material gear_steel base="#cbd5e1" metalness=0.90 roughness=0.20 finish=brushed_metal finish_scale=0.55 finish_strength=0.84 finish_axis=z
material bronze_worm base="#d97706" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.50 finish_strength=0.82 finish_axis=z
material cam_cobalt base="#1d4ed8" metalness=0.14 roughness=0.26 clearcoat=0.38

render:
  look dark-rim
  exposure 1.14
  rim 0.92
  roughness 0.24
  camera iso

part gearbox_base material=housing_slate:
  box base_plate size=[184, 108, 10] at=[8, 0, 5]
  chamfer base_plate d=1.2 edges=top
  box riser_mid size=[48, 48, 18] at=[-34, 0, 19]
  box cam_pedestal size=[38, 38, 22] at=[36, 0, 21]
  bolt base_bolt_fl size="M6" length=14 axis=z at=[-70, 38, 10] material=gear_steel
  mirror base_bolt_fr from base_bolt_fl across xz
  nut base_nut_fl size="M6" axis=z at=[-70, 38, 1] material=gear_steel
  mirror base_nut_fr from base_nut_fl across xz

part input_shaft_train material=gear_steel:
  shaft main_shaft steps=[[12, 20], [8, 14], [12, 26], [8, 14]] chamfer=0.8 at=[-34, 0, 47]
  bearing brg_lower code="608" shaft=main_shaft step=2 against=end
  bearing brg_upper code="608" shaft=main_shaft step=4 against=start
  bevel_gear pinion teeth=bevel_teeth mate_teeth=bevel_teeth module=mod face=8 bore=12 shaft_angle=90 at=[-34, 0, 71] material=bronze_worm
  bevel_gear crown teeth=bevel_teeth mate_teeth=bevel_teeth module=mod face=8 bore=12 mate=pinion material=gear_steel

part worm_cam_train material=bronze_worm:
  worm_wheel main_wheel teeth=worm_teeth module=mod starts=1 d1=worm_d1 face=10 bore=12 at=[36, 0, 32]
  worm drive_worm module=mod starts=1 length=36 wheel=main_wheel bore=8 material=gear_steel
  cam lift_cam base_r=18 lift=cam_lift h=10 profile=cycloidal bore=12 follower=roller roller=6 at=[36, 0, 47] material=cam_cobalt

study drive_torque:
  material steel
  fix bottom
  load 180 on right dir=[0, 1, 0]

check bevel_teeth >= 12
check worm_teeth >= 20`,
  },
  {
    id: 'snapfit-handheld-enclosure',
    icon: 'inventory_2',
    titleKey: 'buildMode.sample.snapfitHandheldEnclosure.title',
    tagsKey: 'buildMode.sample.snapfitHandheldEnclosure.tags',
    promptKey: 'buildMode.sample.snapfitHandheldEnclosure.prompt',
    barocadSource: `param width = 108 [84..140]
param depth = 68 [52..96]
param height = 34 [24..52]
param wall = 3.0 [2.2..4.5]

material abs_slate base="#1e293b" metalness=0.10 roughness=0.46 clearcoat=0.18 finish=cast_grain finish_scale=1.0 finish_strength=0.62
material accent_blue base="#1d4ed8" metalness=0.12 roughness=0.30 clearcoat=0.36

render:
  look studio-white
  exposure 1.08
  rim 0.80
  roughness 0.28
  camera iso

part lower_housing material=abs_slate:
  box body size=[width, depth, height] at=[0, 0, height/2]
  fillet body r=4 edges=vertical
  shell body t=wall open=top
  lip_groove body kind=lip h=3.2 t=1.4 clearance=0.2 side=inner face=top
  boss body od=10 id=3.8 h=14 at=[-width*0.34, -depth*0.28] face=floor draft=1.5 ribs=3
  boss body od=10 id=3.8 h=14 at=[width*0.34, -depth*0.28] face=floor draft=1.5 ribs=3
  boss body od=10 id=3.8 h=14 at=[-width*0.34, depth*0.28] face=floor draft=1.5 ribs=3
  boss body od=10 id=3.8 h=14 at=[width*0.34, depth*0.28] face=floor draft=1.5 ribs=3
  rib body from=[-width*0.22, -depth*0.18] to=[width*0.22, -depth*0.18] t=2.0 h=10 face=floor
  rib body from=[-width*0.22, depth*0.18] to=[width*0.22, depth*0.18] t=2.0 h=10 face=floor
  vent body pattern=slots w=28 h=14 count=5 rib_w=2.0 at=[0, 0] face=floor
  snap_fit body at=[-width*0.12, depth*0.42] len=14 w=7 t=2.0 hook=2.0 dir=270 face=floor
  snap_fit body at=[width*0.12, depth*0.42] len=14 w=7 t=2.0 hook=2.0 dir=270 face=floor

study drop_load:
  material abs
  fix bottom
  load 80 on top dir=[0, 0, -1]

check width > wall * 16
check depth > wall * 12`,
  },
  {
    id: 'louvered-rack-chassis',
    icon: 'layers',
    titleKey: 'buildMode.sample.louveredRackChassis.title',
    tagsKey: 'buildMode.sample.louveredRackChassis.tags',
    promptKey: 'buildMode.sample.louveredRackChassis.prompt',
    barocadSource: `param plate_w = 180 [140..240]
param plate_d = 110 [84..150]
param sheet_t = 3.0 [2.0..5.0]
param bend_r = 2.0 [1.5..4.0]
param flange_h = 38 [28..56]

material steel_panel base="#475569" metalness=0.86 roughness=0.28 finish=brushed_metal finish_scale=0.60 finish_strength=0.84 finish_axis=x

render:
  look dark-rim
  exposure 1.12
  rim 0.88
  roughness 0.26
  camera iso

part rack_tray material=steel_panel:
  sketch base_sk on xy:
    rect w=plate_w h=plate_d
  sheet tray from base_sk t=sheet_t r=bend_r k=0.5
  hole tray d=8 through=true at=[-plate_w*0.42, -plate_d*0.36, sheet_t/2] axis=z
  hole tray d=8 through=true at=[plate_w*0.42, -plate_d*0.36, sheet_t/2] axis=z
  flange tray edge=back len=flange_h angle=90 r=bend_r dir=up position=outside corner=butt gap=0.5
  flange tray edge=front len=22 angle=45 r=bend_r dir=up position=outside corner=butt gap=0.5
  hem tray edge=front type=open len=8 gap=1.2 r=bend_r dir=up
  louver tray w=36 h=8 depth=4.5 count=3 at=[-48, 0] face=top dir=up
  louver tray w=36 h=8 depth=4.5 count=3 at=[0, 0] face=top dir=up
  louver tray w=36 h=8 depth=4.5 count=3 at=[48, 0] face=top dir=up

study rack_load:
  material steel
  fix bottom
  load 150 on top dir=[0, 0, -1]

check plate_w > flange_h * 2
check sheet_t >= 1.5`,
  },
  {
    id: 'precision-leadscrew-stage',
    icon: 'measure',
    titleKey: 'buildMode.sample.precisionLeadscrewStage.title',
    tagsKey: 'buildMode.sample.precisionLeadscrewStage.tags',
    promptKey: 'buildMode.sample.precisionLeadscrewStage.prompt',
    barocadSource: `param stroke = 20mm [0mm..44mm] unit=mm label="Carriage Stroke"
param pitch = 2.5mm [1.8mm..3.5mm] unit=mm label="Leadscrew Pitch"
param mount_angle = 0deg [-15deg..15deg] unit=deg label="Table Tilt Angle"
param flange_bolts = 4 [2..6] type=count label="Flange Bolt Count"

let stage_span = 16.4cm
let rail_y = [-24mm, 24mm]
let screw_z = 22mm
let bevel_angle = (PI / 4) rad
fn nut_x(s) = s - 22mm
fn bolt_ring_z(base_z, radius) = base_z + radius

material stage_anodized base="#1e293b" metalness=0.78 roughness=0.34 finish=bead_blasted finish_scale=0.32 finish_strength=0.62
material chrome_steel base="#e2e8f0" metalness=0.92 roughness=0.18 finish=brushed_metal finish_scale=0.55 finish_strength=0.86 finish_axis=x
material lead_bronze base="#d97706" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.50 finish_strength=0.82 finish_axis=x
material cobalt_plate base="#1d4ed8" metalness=0.16 roughness=0.26 clearcoat=0.38

render:
  look dark-rim
  exposure 1.15
  rim 0.90
  roughness 0.24
  camera iso

part stage_base material=stage_anodized:
  box bed_plate size=[stage_span, 92, 8] at=[0, 0, 4]
  chamfer bed_plate d=1.2 * sin(bevel_angle) edges=top
  box motor_bulkhead size=[12, 68, 34] at=[-76, 0, 25]
  hole motor_bulkhead d=16 through=true at=[-76, 0, screw_z] axis=x
  box bearing_block size=[12, 68, 28] at=[76, 0, 22]
  hole bearing_block d=15 through=true at=[76, 0, screw_z] axis=x
  cylinder rail_left r=4 h=140 axis=x at=[0, rail_y[1], screw_z] material=chrome_steel
  cylinder rail_right r=4 h=140 axis=x at=[0, rail_y[0], screw_z] material=chrome_steel
  box nameplate size=[108, 11, 1.8] at=[0, -40, 8.9] material=cobalt_plate
  emboss nameplate text="정밀 이송축 M12×2 (Ø12±0.05)" depth=0.55 size=3.1 face=top

part leadscrew_rotor material=chrome_steel:
  cylinder screw_shaft r=6 h=136 axis=x at=[0, 0, screw_z]
  thread screw_shaft d=12 pitch=pitch length=68 axis=x at=[0, 0, screw_z]
  cylinder coupler_hub r=9.5 h=12 axis=x at=[-92, 0, screw_z] material=cobalt_plate

part carriage_table material=stage_anodized:
  cylinder nut_collar r=13 h=24 axis=x at=[nut_x(stroke), 0, screw_z] material=lead_bronze
  thread nut_collar d=18.4 pitch=pitch length=24 internal=true axis=x at=[nut_x(stroke), 0, screw_z]
  cylinder sleeve_left r=8.5 h=28 axis=x at=[nut_x(stroke), rail_y[1], screw_z]
  hole sleeve_left d=9.6 through=true at=[nut_x(stroke), rail_y[1], screw_z] axis=x
  cylinder sleeve_right r=8.5 h=28 axis=x at=[nut_x(stroke), rail_y[0], screw_z]
  hole sleeve_right d=9.6 through=true at=[nut_x(stroke), rail_y[0], screw_z] axis=x
  box saddle_bridge size=[24, 54, 7] at=[nut_x(stroke), 0, 38.8]
  box top_table size=[36, 64, 6] at=[nut_x(stroke), 0, 45.6] rot=[mount_angle, 0, 0] material=chrome_steel

part flange_bolt material=chrome_steel:
  cylinder cap_screw r=2.4 h=3.2 axis=x at=[-83.6, 0, bolt_ring_z(screw_z, 13.5mm)]

repeat flange_bolts circular axis=x center=[-82, 0, screw_z]:
  place flange_bolt as motor_bolt

mate carriage_slide slider stage_base carriage_table axis=x limits=[-16, 16]
mate leadscrew_spin revolute stage_base leadscrew_rotor axis=x at=[0, 0, screw_z] limits=[-180, 180]

study thrust_320n:
  material aluminum
  fix bottom
  load 320 on top dir=[0, 0, -1]

check stroke + pitch * 4 <= 60mm
check abs(mount_angle) <= (PI / 12) rad + 0.01deg`,
  },
  {
    id: 'epicyclic-gearbox',
    icon: 'settings',
    titleKey: 'buildMode.sample.epicyclicGearbox.title',
    tagsKey: 'buildMode.sample.epicyclicGearbox.tags',
    promptKey: 'buildMode.sample.epicyclicGearbox.prompt',
    barocadSource: `param mod = 2.0 [1.4..3.0]
param sun_teeth = 18 [12..24]
param planet_teeth = 12 [9..18]
param gear_h = 14 [8..22]

let ring_teeth = sun_teeth + 2 * planet_teeth
let orbit_r = (sun_teeth + planet_teeth) * mod / 2
let ring_outer_r = (ring_teeth / 2 + 1.25) * mod + 7
let base_half = ring_outer_r + 12

material sun_steel base="#e2e8f0" metalness=0.92 roughness=0.18 finish=brushed_metal finish_scale=0.55 finish_strength=0.86 finish_axis=z
material planet_bronze base="#d97706" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.50 finish_strength=0.82 finish_axis=z
material ring_cobalt base="#1d4ed8" metalness=0.16 roughness=0.26 clearcoat=0.38
material carrier_slate base="#1e293b" metalness=0.76 roughness=0.40 finish=cast_grain finish_scale=1.2 finish_strength=0.72
material spider_ti base="#94a3b8" metalness=0.88 roughness=0.28 finish=bead_blasted finish_scale=0.32 finish_strength=0.60

render:
  look dark-rim
  exposure 1.15
  rim 0.92
  roughness 0.24
  camera iso

part carrier_frame material=carrier_slate:
  sketch flange_sk on xy:
    polygon [[-base_half, -base_half], [base_half, -base_half], [base_half, base_half], [-base_half, base_half]] corner_r=16
  extrude base_plate from flange_sk depth=7
  hole base_plate d=10 through=true at=[0, 0, 3.5] axis=z

part sun_drive material=sun_steel:
  gear sun_gear teeth=sun_teeth module=mod h=gear_h bore=10 at=[0, 0, 7.3 + gear_h/2]

part ring_housing material=ring_cobalt:
  gear ring_gear teeth=ring_teeth module=mod h=gear_h internal=true rim=7 at=[0, 0, 7.3 + gear_h/2]

part planet_stage material=planet_bronze:
  gear planet teeth=planet_teeth module=mod h=gear_h bore=6 at=[0, 0, 7.3 + gear_h/2]

part carrier_spider material=spider_ti:
  cylinder pin r=2.8 h=gear_h + 7 axis=z at=[orbit_r, 0, 7.3 + (gear_h + 7)/2]
  strut brace from=[11, 0, 7.3 + gear_h + 4] to=[orbit_r - 3.6, 0, 7.3 + gear_h + 4] size=[6.5, 4.5] wall=1.1

repeat 3 circular axis=z:
  place planet_stage as planet_unit at=[orbit_r, 0, 0]
  place carrier_spider as spider_arm

mate sun_spin revolute carrier_frame sun_drive axis=z at=[0, 0, 7] limits=[-180, 180]

study torque_280n:
  material steel
  fix bottom
  load 280 on right dir=[0, 1, 0]

check ring_teeth > sun_teeth + planet_teeth`,
  },
  {
    id: 'turbo-impeller',
    icon: 'conversion_path',
    titleKey: 'buildMode.sample.turboImpeller.title',
    tagsKey: 'buildMode.sample.turboImpeller.tags',
    promptKey: 'buildMode.sample.turboImpeller.prompt',
    barocadSource: `param shroud_r = 54 [42..72]
param hub_r = 16 [12..24]
param blade_h = 26 [18..38]
param blade_n = 6 [5..9]

let base_z = 14
let mid_z = base_z + blade_h * 0.5
let top_z = base_z + blade_h
let foot_r = shroud_r + 8

material ti_rotor base="#cbd5e1" metalness=0.90 roughness=0.20 finish=brushed_metal finish_scale=0.55 finish_strength=0.84 finish_axis=z
material cobalt_shroud base="#1d4ed8" metalness=0.14 roughness=0.26 clearcoat=0.38
material carbon_stand base="#1e293b" metalness=0.16 roughness=0.36 clearcoat=0.28 finish=carbon_weave finish_scale=2.4 finish_strength=0.60
material copper_strut base="#ea580c" metalness=0.88 roughness=0.26 finish=bead_blasted finish_scale=0.30 finish_strength=0.58

render:
  look dark-rim
  exposure 1.16
  rim 0.94
  roughness 0.22
  camera iso

part test_stand material=carbon_stand:
  cylinder plinth_ring r=foot_r + 6 h=5 axis=z at=[0, 0, 2.5]
  hole plinth_ring d=foot_r * 1.45 through=true at=[0, 0, 2.5] axis=z

part truss_leg material=copper_strut:
  strut leg_a from=[foot_r, -8, 5] to=[shroud_r - 1, 6, base_z] r=2.6 wall=0.7
  strut leg_b from=[foot_r, 8, 5] to=[shroud_r - 1, -6, base_z] r=2.6 wall=0.7

part venturi_duct material=cobalt_shroud:
  cylinder duct_raw r=shroud_r h=blade_h + 4 axis=z at=[0, 0, base_z + (blade_h + 4)/2 - 2]
  shell duct_raw t=3.2 open=[top, bottom]

part rotor_hub material=ti_rotor:
  cone nose_cone r1=hub_r + 3 r2=hub_r * 0.58 h=blade_h + 4 axis=z at=[0, 0, base_z + (blade_h + 4)/2 - 1]
  hole nose_cone d=8 through=true at=[0, 0, base_z + 6] axis=z

part twisted_blade material=ti_rotor:
  sketch s_root on xy at=[0, 0, base_z]:
    spline [[hub_r - 1, -2.2], [hub_r + 14, -4.5], [shroud_r - 7, -1.2], [hub_r + 15, 2.4]]
  sketch s_mid on xy at=[0, 0, mid_z]:
    spline [[hub_r - 2, 1.5], [hub_r + 13, 3.8], [shroud_r - 8, 9.5], [hub_r + 12, 8.2]]
  sketch s_tip on xy at=[0, 0, top_z]:
    spline [[hub_r * 0.65, 5.2], [hub_r + 9, 10.5], [shroud_r - 11, 18.0], [hub_r + 7, 14.2]]
  loft vane from [s_root, s_mid, s_tip] smooth=true

repeat 4 circular axis=z:
  place truss_leg as stand_bay

repeat blade_n circular axis=z:
  place twisted_blade as blade

check shroud_r > hub_r + 22`,
  },
  {
    id: 'winter-garden',
    icon: 'architecture',
    titleKey: 'buildMode.sample.winterGarden.title',
    tagsKey: 'buildMode.sample.winterGarden.tags',
    promptKey: 'buildMode.sample.winterGarden.prompt',
    barocadSource: `param total_len = 530 [400..700]
param wing_span = 110 [80..160]
param drum_h = 36 [24..60]
param dome_r = 68 [50..95]

let half_len = total_len / 2
let half_wing = wing_span / 2
let rib_r = dome_r + 1.1
let rib_mid_xy = rib_r * cos(rad(45))
let rib_mid_z = drum_h + rib_r * sin(rad(45))
let rib_top_xy = 9
let rib_top_z = drum_h + sqrt(rib_r * rib_r - rib_top_xy * rib_top_xy)
let arch_step = 38
let arch_start_x = dome_r + 26

material limestone base="#d6d3d1" metalness=0.06 roughness=0.72
material wrought_iron base="#1e293b" metalness=0.88 roughness=0.32
material dome_glass base="#bae6fd" metalness=0.04 roughness=0.06 opacity=0.34 transmission=0.86 ior=1.50 film=0.25 clearcoat=0.55
material lantern_glow base="#fbbf24" metalness=0.10 roughness=0.22 emissive="#f59e0b"
material parterre_hedge base="#15803d" metalness=0.05 roughness=0.78

render:
  look dark-rim
  exposure 1.16
  rim 0.92
  roughness 0.24
  camera iso

part stone_plinth material=limestone:
  sketch plinth_sk on xy:
    polygon [[-half_len, -half_wing - 12], [half_len, -half_wing - 12], [half_len, half_wing + 12], [-half_len, half_wing + 12]] corner_r=16
  extrude slab from plinth_sk depth=6

part parterre_beds material=parterre_hedge:
  box hedge_ne size=[68, 22, 4] at=[arch_start_x + arch_step*1.5, half_wing*0.44, 8]
  mirror hedge_nw from hedge_ne across yz
  box hedge_se size=[68, 22, 4] at=[arch_start_x + arch_step*1.5, -half_wing*0.44, 8]
  mirror hedge_sw from hedge_se across yz

part central_rotunda:
  cylinder warm_lantern r=8 h=drum_h + 16 axis=z at=[0, 0, 6 + (drum_h + 16)/2] material=lantern_glow
  pipe drum_ring path=[[dome_r, 0, drum_h], [0, dome_r, drum_h], [-dome_r, 0, drum_h], [0, -dome_r, drum_h], [dome_r, 0, drum_h]] r=1.8 wall=0.5 smooth=true material=wrought_iron
  dome glass_cupola r=dome_r wall=1.6 at=[0, 0, drum_h] material=dome_glass
  torus oculus_ring R=9 r=1.5 axis=z at=[0, 0, rib_top_z] material=wrought_iron

part dome_rib material=wrought_iron:
  pipe meridian path=[[rib_r, 0, 6], [rib_r, 0, drum_h], [rib_mid_xy, 0, rib_mid_z], [rib_top_xy, 0, rib_top_z]] r=1.1 wall=0.35 smooth=true

part wing_arch material=wrought_iron:
  pipe vault path=[[0, -half_wing, 6], [0, -half_wing, drum_h], [0, 0, drum_h + half_wing * 0.70], [0, half_wing, drum_h], [0, half_wing, 6]] r=1.2 wall=0.35 corner_r=14

repeat 12 circular axis=z:
  place dome_rib as rib

repeat 4 linear step=[arch_step, 0, 0]:
  place wing_arch as east_arch at=[arch_start_x, 0, 0]

repeat 4 linear step=[-arch_step, 0, 0]:
  place wing_arch as west_arch at=[-arch_start_x, 0, 0]

check arch_start_x + 3 * arch_step < half_len`,
  },
  {
    id: 'planetary-manifold',
    icon: 'precision_manufacturing',
    titleKey: 'buildMode.sample.planetaryManifold.title',
    tagsKey: 'buildMode.sample.planetaryManifold.tags',
    promptKey: 'buildMode.sample.planetaryManifold.prompt',
    barocadSource: `param mod = 2.2 [1.5..3.2]
param sun_teeth = 18 [12..28]
param planet_teeth = 12 [8..20]
param gear_h = 12 [8..20]

let orbit_r = (sun_teeth + planet_teeth) * mod / 2
let planet_tip_r = (planet_teeth / 2 + 1) * mod
let dome_r = orbit_r + planet_tip_r + 8
let carrier_r = dome_r + 16
let pipe_x = -dome_r - 6
let pipe_top_z = 8 + dome_r + 7

material alloy_steel base="#94a3b8" metalness=0.90 roughness=0.22 finish=brushed_metal finish_scale=0.55 finish_strength=0.84 finish_axis=z
material bronze_planet base="#d97706" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.50 finish_strength=0.82 finish_axis=z
material slate_carrier base="#1e293b" metalness=0.76 roughness=0.40 finish=cast_grain finish_scale=1.2 finish_strength=0.72
material copper_pipe base="#ea580c" metalness=0.90 roughness=0.20 finish=brushed_metal finish_scale=0.48 finish_strength=0.78 finish_axis=z
material sight_glass base="#e0f2fe" metalness=0.03 roughness=0.06 opacity=0.30 transmission=0.90 ior=1.52 film=0.38 clearcoat=0.55

render:
  look studio-white
  exposure 1.10
  rim 0.84
  roughness 0.24
  camera iso

part carrier_base material=slate_carrier:
  sketch flange_sk on xy:
    polygon [[-carrier_r, -carrier_r*0.86], [carrier_r, -carrier_r*0.86], [carrier_r, carrier_r*0.86], [-carrier_r, carrier_r*0.86]] corner_r=16
  extrude base_plate from flange_sk depth=8
  hole base_plate d=10 through=true at=[0, 0, 4] axis=z

part sun_drive material=alloy_steel:
  gear sun_gear teeth=sun_teeth module=mod h=gear_h bore=10 at=[0, 0, 8.3 + gear_h/2]

part planet_pinion material=bronze_planet:
  gear planet teeth=planet_teeth module=mod h=gear_h bore=6 at=[0, 0, 8.3 + gear_h/2]

part lube_manifold material=copper_pipe:
  pipe oil_line path=[[pipe_x, 0, 8.3], [pipe_x, 0, pipe_top_z], [-7.0, 0, pipe_top_z]] r=3.2 wall=0.8 corner_r=12
  cylinder apex_fitting r=6.5 h=5 axis=z at=[0, 0, 8.3 + dome_r + 2.5]

part inspection_bell material=sight_glass:
  dome sight_dome r=dome_r wall=2.0 at=[0, 0, 8.3]

repeat 3 circular axis=z:
  place planet_pinion as planet_unit at=[orbit_r, 0, 0]

mate sun_spin revolute carrier_base sun_drive axis=z at=[0, 0, 8] limits=[-180, 180]

study gear_torque_220n:
  material steel
  fix bottom
  load 220 on right dir=[0, 1, 0]

check dome_r - 2.0 > orbit_r + planet_tip_r + 4`,
  },
  {
    id: 'laptop-stand',
    icon: 'layers',
    titleKey: 'buildMode.sample.laptopStand.title',
    tagsKey: 'buildMode.sample.laptopStand.tags',
    promptKey: 'buildMode.sample.laptopStand.prompt',
    barocadSource: `param base_w = 210 [160..280]
param base_d = 180 [140..240]
param plate_t = 6 [4..10]
param deck_h = 68 [45..110]

material brushed_al base="#cbd5e1" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.55 finish_strength=0.82 finish_axis=x
material grip_pad base="#1e293b" metalness=0.04 roughness=0.72 finish=leather_grain finish_scale=0.95 finish_strength=0.70

render:
  look studio-white
  exposure 1.08
  rim 0.78
  roughness 0.26
  camera iso

part base material=brushed_al:
  box foot_plate size=[base_w, base_d, plate_t] at=[0, 0, plate_t/2]
  hole foot_plate d=28 through=true at=[-52, 0, plate_t/2] axis=z
  hole foot_plate d=28 through=true at=[52, 0, plate_t/2] axis=z
  chamfer foot_plate d=1.2 edges=top
  box rear_riser size=[base_w*0.72, 14, deck_h*0.54] at=[0, -base_d/2 + 16, plate_t + 0.3 + deck_h*0.27]

part deck material=brushed_al:
  box tray size=[base_w, base_d*0.86, plate_t] at=[0, 6, deck_h + plate_t/2] rot=[14, 0, 0]
  box front_lip size=[base_w*0.64, 10, 14] at=[0, -base_d*0.43, deck_h - 10.5] rot=[14, 0, 0] material=grip_pad

mate tilt_hinge revolute base deck axis=x at=[0, -base_d/2 + 20, deck_h*0.72 + 1] limits=[-15, 35]

study load_20n:
  material aluminum
  fix bottom
  load 20 on top dir=[0, 0, -1]

check base_w >= 150
check deck_h > plate_t * 5`,
  },
  {
    id: 'ceramic-carafe',
    icon: 'waves',
    titleKey: 'buildMode.sample.ceramicCarafe.title',
    tagsKey: 'buildMode.sample.ceramicCarafe.tags',
    promptKey: 'buildMode.sample.ceramicCarafe.prompt',
    barocadSource: `param base_r = 40 [28..58]
param spout_rx = 27 [18..42]
param spout_ry = 21 [14..34]
param height = 124 [88..180]
param wall = 3.6 [2.4..6]

material porcelain base="#f1f5f9" metalness=0.06 roughness=0.32 clearcoat=0.65
material walnut_collar base="#7c4a2d" metalness=0.06 roughness=0.64 finish=leather_grain finish_scale=0.95 finish_strength=0.72

render:
  look warm-hero
  exposure 1.06
  rim 0.72
  roughness 0.32
  camera iso
  turntable true seconds=16

part vessel material=porcelain:
  sketch s_base on xy at=[0, 0, 0]:
    circle r=base_r
  sketch s_top on xy at=[0, 0, height]:
    ellipse rx=spout_rx ry=spout_ry
  loft body from [s_base, s_top] smooth=true
  shell body t=wall open=top

part grip_ring material=walnut_collar:
  torus collar R=spout_rx + 10.5 r=3.6 axis=z at=[0, 0, height*0.72]

check spout_ry > wall * 3
check height > base_r * 2`,
  },
  {
    id: 'gear-wheel',
    icon: 'settings',
    titleKey: 'buildMode.sample.gearWheel.title',
    tagsKey: 'buildMode.sample.gearWheel.tags',
    promptKey: 'buildMode.sample.gearWheel.prompt',
    barocadSource: `param pitch_r = 42 [28..70]
param face_w = 14 [8..28]
param hub_r = 18 [12..28]
param bore_d = 14 [8..22]
param teeth_n = 16 [10..28]

material gear_steel base="#94a3b8" metalness=0.90 roughness=0.22 finish=brushed_metal finish_scale=0.52 finish_strength=0.84 finish_axis=z
material bronze_bush base="#d97706" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.48 finish_strength=0.82 finish_axis=z

render:
  look dark-rim
  exposure 1.14
  rim 0.92
  roughness 0.24
  camera iso

part spur_gear material=gear_steel:
  cylinder rim_disc r=pitch_r - 2.5 h=face_w axis=z at=[0, 0, face_w/2]
  box tooth_seed size=[6.5, 4.8, face_w] at=[pitch_r, 0, face_w/2]
  pattern gear_teeth from tooth_seed circular count=teeth_n axis=z
  union rim_disc gear_teeth
  cylinder center_hub r=hub_r h=face_w + 8 axis=z at=[0, 0, (face_w + 8)/2]
  union rim_disc center_hub
  hole rim_disc d=bore_d through=true at=[0, 0, (face_w + 8)/2] axis=z
  hole rim_disc d=8 through=true at=[pitch_r*0.58, 0, face_w/2] axis=z
  hole rim_disc d=8 through=true at=[-pitch_r*0.58, 0, face_w/2] axis=z

part bushing material=bronze_bush:
  cylinder sleeve r=bore_d/2 - 0.2 h=face_w + 8 axis=z at=[0, 0, (face_w + 8)/2]
  hole sleeve d=bore_d*0.58 through=true at=[0, 0, (face_w + 8)/2] axis=z

study torque_180n:
  material steel
  fix bottom
  load 180 on right dir=[0, 1, 0]

check pitch_r > hub_r + 12
check hub_r * 2 > bore_d + 8`,
  },
  {
    id: 'drone-frame',
    icon: 'hub',
    titleKey: 'buildMode.sample.droneFrame.title',
    tagsKey: 'buildMode.sample.droneFrame.tags',
    promptKey: 'buildMode.sample.droneFrame.prompt',
    barocadSource: `param arm_len = 96 [68..140]
param arm_w = 14 [10..22]
param deck_t = 4 [3..7]
param motor_r = 14 [10..20]

material weave_carbon base="#1e293b" metalness=0.16 roughness=0.32 clearcoat=0.32 finish=carbon_weave finish_scale=2.2 finish_strength=0.60
material cobalt_alloy base="#2563eb" metalness=0.86 roughness=0.28 finish=bead_blasted finish_scale=0.30 finish_strength=0.60
material stator_copper base="#ea580c" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.45 finish_strength=0.82 finish_axis=z

render:
  look dark-rim
  exposure 1.15
  rim 0.95
  roughness 0.28
  camera iso

part core_bay material=weave_carbon:
  box lower_deck size=[88, 52, deck_t] at=[0, 0, deck_t/2]
  box upper_deck size=[76, 44, deck_t] at=[0, 0, 22]
  cylinder standoff_fl r=2.6 h=15.4 axis=z at=[22, 13, 12.0] material=cobalt_alloy
  cylinder standoff_fr r=2.6 h=15.4 axis=z at=[22, -13, 12.0] material=cobalt_alloy
  cylinder standoff_rl r=2.6 h=15.4 axis=z at=[-22, 13, 12.0] material=cobalt_alloy
  cylinder standoff_rr r=2.6 h=15.4 axis=z at=[-22, -13, 12.0] material=cobalt_alloy

part motor_arm material=weave_carbon:
  box boom size=[arm_len - 32, arm_w, deck_t + 1] at=[32 + (arm_len - 32)/2, 0, (deck_t + 1)/2 + deck_t + 0.3]
  cylinder mount_pad r=motor_r + 2 h=deck_t + 1 axis=z at=[arm_len, 0, (deck_t + 1)/2 + deck_t + 0.3]
  union boom mount_pad
  cylinder stator_bell r=motor_r h=11 axis=z at=[arm_len, 0, deck_t*2 + 7.2] material=stator_copper
  torus prop_guard R=motor_r + 8 r=2.2 axis=z at=[arm_len, 0, deck_t*2 + 12.5] material=cobalt_alloy

place motor_arm as arm_fl rot=[0, 0, 42]
place motor_arm as arm_fr rot=[0, 0, -42]
place motor_arm as arm_rl rot=[0, 0, 138]
place motor_arm as arm_rr rot=[0, 0, -138]

study thrust_60n:
  material carbon
  fix bottom
  load 60 on top dir=[0, 0, 1]

check arm_len > motor_r * 4`,
  },
  {
    id: 'watch-case',
    icon: 'adjust',
    titleKey: 'buildMode.sample.watchCase.title',
    tagsKey: 'buildMode.sample.watchCase.tags',
    promptKey: 'buildMode.sample.watchCase.prompt',
    barocadSource: `param case_r = 21 [17..26]
param case_h = 11 [8..16]
param dial_r = 17.5 [14..22]
param crown_d = 6.4 [4.8..8.4]

material brushed_ti base="#94a3b8" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.45 finish_strength=0.86 finish_axis=x
material dial_navy base="#0f172a" metalness=0.12 roughness=0.26 clearcoat=0.65
material rose_crown base="#d97706" metalness=0.92 roughness=0.20 finish=knurled finish_scale=1.6 finish_strength=0.90

render:
  look dark-rim
  exposure 1.16
  rim 0.94
  roughness 0.22
  camera iso
  turntable true seconds=14

part case_body material=brushed_ti:
  cylinder mid_case r=case_r h=case_h axis=z at=[0, 0, case_h/2]
  chamfer mid_case d=1.1 edges=top
  cylinder crown_tube r=crown_d*0.58 h=4.2 axis=x at=[case_r + 2.4, 0, case_h/2]
  thread crown_tube d=crown_d*0.82 pitch=1.2 length=4.6 internal=true axis=x at=[case_r + 2.4, 0, case_h/2]
  cylinder dial_plate r=dial_r h=1.6 axis=z at=[0, 0, case_h + 1.0] material=dial_navy
  torus bezel_ring R=dial_r + 1.8 r=1.3 axis=z at=[0, 0, case_h + 1.8]
  box lug_pair_l size=[10, 4.2, 5.5] at=[0, case_r + 2.5, 4.5]
  mirror lugs_top from lug_pair_l across xz

part crown_assembly material=rose_crown:
  cylinder stem r=crown_d*0.23 h=4.6 axis=x at=[case_r + 3.8, 0, case_h/2]
  cylinder head r=crown_d*0.62 h=3.4 axis=x at=[case_r + 8.0, 0, case_h/2]

mate crown_pull slider case_body crown_assembly axis=x limits=[0, 3.5]

check case_r > dial_r + 2
check crown_d < case_h`,
  },
  {
    id: 'coil-damper',
    icon: 'graphic_eq',
    titleKey: 'buildMode.sample.coilDamper.title',
    tagsKey: 'buildMode.sample.coilDamper.tags',
    promptKey: 'buildMode.sample.coilDamper.prompt',
    barocadSource: `param coil_r = 22 [16..34]
param wire_r = 3.2 [2.0..4.8]
param pitch = 14 [9.5..22]
param turns = 4 [3..6]
param rod_r = 6.5 [4.5..10]

material spring_cobalt base="#1d4ed8" metalness=0.12 roughness=0.24 clearcoat=0.36
material anodized_dark base="#1e293b" metalness=0.78 roughness=0.32 finish=bead_blasted finish_scale=0.32 finish_strength=0.62
material chrome_rod base="#e2e8f0" metalness=0.96 roughness=0.14 finish=brushed_metal finish_scale=0.48 finish_strength=0.82 finish_axis=z

render:
  look studio-white
  exposure 1.08
  rim 0.80
  roughness 0.24
  camera iso

part damper_body material=anodized_dark:
  cylinder reservoir r=coil_r - wire_r - 2.4 h=turns * pitch * 0.72 axis=z at=[0, 0, turns * pitch * 0.36]
  shell reservoir t=2.2 open=top
  cylinder lower_perch r=coil_r + wire_r + 2 h=6 axis=z at=[0, 0, 9]
  cylinder perch_bore r=coil_r - wire_r - 2.2 h=8 axis=z at=[0, 0, 9]
  subtract lower_perch perch_bore

part coil_spring material=spring_cobalt:
  helix main_coil r=coil_r pitch=pitch turns=turns wire=wire_r at=[0, 0, 12 + wire_r + (turns * pitch)/2]

part upper_mount material=anodized_dark:
  cylinder piston_rod r=rod_r h=turns * pitch * 0.86 axis=z at=[0, 0, 12 + 2*wire_r + turns * pitch * 0.57] material=chrome_rod
  cylinder top_perch r=coil_r + wire_r + 2 h=7 axis=z at=[0, 0, 15.5 + 2*wire_r + turns * pitch]

mate damper_stroke slider damper_body upper_mount axis=z limits=[-12, 10]

study compression_350n:
  material steel
  fix bottom
  load 350 on top dir=[0, 0, -1]

check pitch > wire_r * 2.4
check coil_r > wire_r + rod_r + 4`,
  },
  {
    id: 'engraved-enclosure',
    icon: 'inventory_2',
    titleKey: 'buildMode.sample.engravedEnclosure.title',
    tagsKey: 'buildMode.sample.engravedEnclosure.tags',
    promptKey: 'buildMode.sample.engravedEnclosure.prompt',
    barocadSource: `param width = 104 [74..160]
param depth = 72 [52..120]
param height = 36 [24..64]
param wall = 3.2 [2.2..5.5]
param lid_t = 5 [3.5..8]

material slate_housing base="#334155" metalness=0.68 roughness=0.40 finish=cast_grain finish_scale=1.1 finish_strength=0.70
material cobalt_lid base="#1d4ed8" metalness=0.14 roughness=0.26 clearcoat=0.38
material brass_gland base="#d97706" metalness=0.88 roughness=0.22 finish=knurled finish_scale=1.8 finish_strength=0.88

render:
  look studio-white
  exposure 1.06
  rim 0.76
  roughness 0.28
  camera iso

part enclosure_base material=slate_housing:
  box tub size=[width, depth, height] at=[0, 0, height/2]
  shell tub t=wall open=top
  engrave tub text="IP67" depth=0.9 size=6.5 face=front
  box mount_ear_l size=[12, 26, 4.5] at=[-width/2 - 6.3, 0, 2.25]
  hole mount_ear_l d=5.2 through=true at=[-width/2 - 6.3, 0, 2.25] axis=z
  box mount_ear_r size=[12, 26, 4.5] at=[width/2 + 6.3, 0, 2.25]
  hole mount_ear_r d=5.2 through=true at=[width/2 + 6.3, 0, 2.25] axis=z

part top_cover material=cobalt_lid:
  box lid size=[width, depth, lid_t] at=[0, 0, height + lid_t/2 + 1]
  chamfer lid d=1.2 edges=top
  emboss lid text="BARO" depth=1.0 size=7.5 face=top

part cable_port material=brass_gland:
  cylinder gland_nut r=9 h=10 axis=x at=[width/2 + 5, 0, height*0.52]
  thread gland_nut d=11 pitch=2.0 length=6.0 internal=true axis=x at=[width/2 + 5, 0, height*0.52]

mate lid_open slider enclosure_base top_cover axis=z limits=[0, 24]

check width > wall * 10
check height > wall * 5`,
  },
  {
    id: 'modular-rover',
    icon: 'widgets',
    titleKey: 'buildMode.sample.modularRover.title',
    tagsKey: 'buildMode.sample.modularRover.tags',
    promptKey: 'buildMode.sample.modularRover.prompt',
    barocadSource: `param chassis_len = 148 [110..210]
param chassis_w = 82 [60..120]
param bogie_span = 76 [56..110]
param wheel_r = 18 [13..26]
param wheel_w = 13 [9..20]

material rover_white base="#e2e8f0" metalness=0.10 roughness=0.38 clearcoat=0.30 finish=bead_blasted finish_scale=0.32 finish_strength=0.58
material solar_navy base="#1e3a8a" metalness=0.16 roughness=0.22 clearcoat=0.62 finish=carbon_weave finish_scale=2.2 finish_strength=0.55
material tire_rubber base="#1f2937" metalness=0.05 roughness=0.78 finish=leather_grain finish_scale=1.0 finish_strength=0.72
material ti_frame base="#94a3b8" metalness=0.88 roughness=0.24 finish=brushed_metal finish_scale=0.55 finish_strength=0.82 finish_axis=x

render:
  look dark-rim
  exposure 1.14
  rim 0.90
  roughness 0.26
  camera iso

part rover_hull material=rover_white:
  box main_deck size=[chassis_len, chassis_w, 22] at=[0, 0, wheel_r + 16]
  chamfer main_deck d=2.0 edges=top
  box solar_panel size=[chassis_len*0.72, chassis_w*0.82, 2.6] at=[-8, 0, wheel_r + 28.6] material=solar_navy
  cylinder mast_post r=4.2 h=24 axis=z at=[chassis_len*0.30, 0, wheel_r + 42.3] material=ti_frame
  box nav_head size=[18, 28, 12] at=[chassis_len*0.30, 0, wheel_r + 60.6]
  emboss nav_head text="V6" depth=0.8 size=5 face=front

part rocker_beam material=ti_frame:
  box strut size=[bogie_span + 14, 7, 8] at=[0, 0, wheel_r + 4.4]

part drive_wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y material=tire_rubber
  cylinder tire_bore r=wheel_r*0.58 h=wheel_w + 3.0 axis=y material=tire_rubber
  subtract tire tire_bore
  cylinder hub r=wheel_r*0.56 h=wheel_w + 1.2 axis=y material=ti_frame

subassembly bogie_unit:
  place rocker_beam as arm at=[0, 0, 0]
  place drive_wheel as wheel_front at=[bogie_span/2, 0, 0]
  place drive_wheel as wheel_rear at=[-bogie_span/2, 0, 0]

place bogie_unit as bogie_left at=[0, chassis_w/2 + wheel_w/2 + 4, wheel_r]
place bogie_unit as bogie_right at=[0, -chassis_w/2 - wheel_w/2 - 4, wheel_r]

mate rocker_left revolute rover_hull bogie_left axis=y at=[0, chassis_w/2 + 4, wheel_r + 12] limits=[-18, 18]

check bogie_span > wheel_r * 3
check chassis_len > bogie_span + 30`,
  },
  {
    id: 'aerodynamic-subd-fairing',
    icon: 'waves',
    titleKey: 'buildMode.sample.aerodynamicSubdFairing.title',
    tagsKey: 'buildMode.sample.aerodynamicSubdFairing.tags',
    promptKey: 'buildMode.sample.aerodynamicSubdFairing.prompt',
    barocadSource: `param span = 160 [120..220]
param width = 76 [56..108]
param shell_t = 2.6 [1.6..4.5]
param pod_h = 24 [16..34]

material shell_pearl base="#e2e8f0" metalness=0.12 roughness=0.26 clearcoat=0.42 finish=bead_blasted finish_scale=0.30 finish_strength=0.52
material canopy_tint base="#0f172a" metalness=0.04 roughness=0.06 opacity=0.42 transmission=0.78 ior=1.52 film=0.35 clearcoat=0.55
material carbon_trim base="#1e293b" metalness=0.18 roughness=0.32 clearcoat=0.32 finish=carbon_weave finish_scale=2.2 finish_strength=0.60
material ti_mount base="#94a3b8" metalness=0.88 roughness=0.22 finish=brushed_metal finish_scale=0.55 finish_strength=0.82 finish_axis=x

render:
  look dark-rim
  exposure 1.15
  rim 0.90
  roughness 0.24
  camera iso

part fairing_body material=shell_pearl:
  sketch nose_s on yz at=[-span*0.50, 0, 0]:
    ellipse rx=width*0.18 ry=10 cx=0 cy=11
  sketch mid_f_s on yz at=[-span*0.14, 0, 0]:
    ellipse rx=width*0.48 ry=24 cx=0 cy=16
  sketch mid_a_s on yz at=[span*0.18, 0, 0]:
    ellipse rx=width*0.42 ry=20 cx=0 cy=15
  sketch aft_s on yz at=[span*0.50, 0, 0]:
    ellipse rx=width*0.16 ry=9 cx=0 cy=12
  surface_loft canopy_skin from [nose_s, mid_f_s, mid_a_s, aft_s] smooth=true
  thicken canopy_skin t=shell_t dir=in as fairing_shell

part cockpit_dome material=canopy_tint:
  subd_box pod_core size=[68, 38, pod_h] divs=2 level=2 at=[-12, 0, 52.5]

part dorsal_hatch material=carbon_trim:
  sketch hatch_s on xy at=[42, 0, 41.5]:
    rect w=36 h=20
  surface_patch hatch_skin from hatch_s continuity=G1 bulge=0.35
  thicken hatch_skin t=2.0 dir=out as hatch_cap

part mount_ear material=ti_mount:
  box ear_plate size=[20, 14, 4] at=[0, 0, 2]
  hole ear_plate d=5.2 through=true at=[0, 0, 2]

place mount_ear as ear_fl at=[-span*0.20, width*0.62, 6]
place mount_ear as ear_fr at=[-span*0.20, -width*0.62, 6]
place mount_ear as ear_rl at=[span*0.20, width*0.58, 6]
place mount_ear as ear_rr at=[span*0.20, -width*0.58, 6]

check span > width * 1.4
check shell_t >= 1.6`,
  },
  {
    id: 'welded-steel-gantry',
    icon: 'architecture',
    titleKey: 'buildMode.sample.weldedSteelGantry.title',
    tagsKey: 'buildMode.sample.weldedSteelGantry.tags',
    promptKey: 'buildMode.sample.weldedSteelGantry.prompt',
    barocadSource: `param span_x = 180 [140..240]
param span_y = 104 [80..140]
param col_h = 116 [90..160]
param tube_w = 18 [14..24]
param tube_wall = 2.4 [1.6..4.0]
param trolley_x = 0 [-52..52]

material frame_steel base="#334155" metalness=0.84 roughness=0.38 finish=cast_grain finish_scale=1.1 finish_strength=0.68
material beam_alloy base="#94a3b8" metalness=0.88 roughness=0.22 finish=brushed_metal finish_scale=0.58 finish_strength=0.84 finish_axis=y
material plate_dark base="#1e293b" metalness=0.82 roughness=0.36 finish=bead_blasted finish_scale=0.32 finish_strength=0.62
material trolley_amber base="#d97706" metalness=0.14 roughness=0.28 clearcoat=0.40

render:
  look dark-rim
  exposure 1.14
  rim 0.90
  roughness 0.28
  camera iso

frame gantry_frame path=[[-span_x/2, -span_y/2, 0], [-span_x/2, -span_y/2, col_h], [span_x/2, -span_y/2, col_h], [span_x/2, -span_y/2, 0], [-span_x/2, span_y/2, 0], [-span_x/2, span_y/2, col_h], [span_x/2, span_y/2, col_h], [span_x/2, span_y/2, 0]] segments=[[0,1],[1,2],[2,3],[4,5],[5,6],[6,7],[1,5],[2,6]] profile=rect size=[tube_w, tube_w] wall=tube_wall corner=miter material=frame_steel
gusset gus_fl on gantry_frame point=1 members=[0,1] legs=[26, 26] t=4 material=plate_dark
gusset gus_fr on gantry_frame point=2 members=[1,2] legs=[26, 26] t=4 material=plate_dark
gusset gus_rl on gantry_frame point=5 members=[3,4] legs=[26, 26] t=4 material=plate_dark
gusset gus_rr on gantry_frame point=6 members=[4,5] legs=[26, 26] t=4 material=plate_dark
end_cap cap_fl on gantry_frame member=0 end=start fit=over t=3.5 material=plate_dark
end_cap cap_fr on gantry_frame member=2 end=end fit=over t=3.5 material=plate_dark
end_cap cap_rl on gantry_frame member=3 end=start fit=over t=3.5 material=plate_dark
end_cap cap_rr on gantry_frame member=5 end=end fit=over t=3.5 material=plate_dark

part bridge_beam material=beam_alloy:
  frame rail_ibeam path=[[trolley_x, -span_y/2 - 14, col_h + tube_w/2 + 8], [trolley_x, span_y/2 + 14, col_h + tube_w/2 + 8]] profile=ibeam size=[16, 12] wall=2.4 material=beam_alloy

part leg_foot material=plate_dark:
  box foot_plate size=[38, 38, 5] at=[0, 0, -6]
  hole foot_plate d=4.8 through=true at=[13, 13, -6]
  hole foot_plate d=4.8 through=true at=[-13, 13, -6]
  hole foot_plate d=4.8 through=true at=[13, -13, -6]
  hole foot_plate d=4.8 through=true at=[-13, -13, -6]

place leg_foot as foot_fl at=[-span_x/2, -span_y/2, 0]
place leg_foot as foot_fr at=[span_x/2, -span_y/2, 0]
place leg_foot as foot_rl at=[-span_x/2, span_y/2, 0]
place leg_foot as foot_rr at=[span_x/2, span_y/2, 0]

part roller_wheel material=beam_alloy:
  cylinder wheel r=6 h=4 axis=x

part hoist_trolley material=trolley_amber:
  box carriage size=[28, 36, 10] at=[trolley_x, 0, col_h + tube_w/2 + 30]
  box cheek_l size=[4, 34, 18] at=[trolley_x - 16.5, 0, col_h + tube_w/2 + 16] material=plate_dark
  box cheek_r size=[4, 34, 18] at=[trolley_x + 16.5, 0, col_h + tube_w/2 + 16] material=plate_dark
  cylinder hook_stem r=3.5 h=16 axis=z at=[trolley_x, 0, col_h + tube_w/2 - 8.5] material=plate_dark

subassembly trolley_bogie:
  place hoist_trolley as body at=[0, 0, 0]
  place roller_wheel as wheel_fl at=[trolley_x - 11.5, 12, col_h + tube_w/2 + 18.6]
  place roller_wheel as wheel_fr at=[trolley_x + 11.5, 12, col_h + tube_w/2 + 18.6]
  place roller_wheel as wheel_rl at=[trolley_x - 11.5, -12, col_h + tube_w/2 + 18.6]
  place roller_wheel as wheel_rr at=[trolley_x + 11.5, -12, col_h + tube_w/2 + 18.6]

place trolley_bogie as bogie_main at=[0, 0, 0]

mate trolley_slide slider gantry_frame bridge_beam axis=x limits=[-52, 52]
mate hoist_cross slider bridge_beam bogie_main axis=y limits=[-36, 36]

check span_x > span_y
check col_h > tube_w * 4`,
  },
] as const;

export function findBuildSampleById(sampleId: string): BuildSampleItem | null {
  return BUILD_SAMPLE_CATALOG.find(item => item.id === sampleId) ?? null;
}
