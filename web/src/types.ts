export type TrackStatus = "GREEN" | "YELLOW" | "SC" | "VSC" | "RED";
export type DryCompound = "SOFT" | "MEDIUM" | "HARD";
export type CameraMode = "3d" | "chase" | "top";
export type ViewMode = "broadcast" | "engineer";
export type NavSection = "replay" | "learn";

export interface BenchmarkCardMetric {
  model_id: string;
  task: string;
  split_2025: string;
  split_2026: string;
  verdict: string;
}

export interface CaseStudyIndexEntry {
  slug: string;
  title: string;
  subtitle: string;
  narrative_tag: string;
  filename: string;
  year: number;
  circuit: string;
  target_driver_code: string;
}

export interface BenchmarkManifestBundle {
  schema_version: string;
  n_races_train: number;
  n_races_2025: number;
  n_races_2026: number;
  sim20_1000_rollouts_median_ms: number;
  models: BenchmarkCardMetric[];
  case_studies: CaseStudyIndexEntry[];
}

export interface LapTimelineCarFrame {
  driver_number: number;
  driver_code: string;
  team_name: string;
  live_position: number;
  pit_corrected_position: number;
  stops_completed: number;
  compound: string;
  tyre_age: number;
  gap_to_leader_s: number;
  unserved_penalty_s: number;
  has_unserved_drive_through: boolean;
  deg_slope_mean: number | null;
  pred_lap_h1_s: number | null;
  pred_lap_h5_s: number | null;
  pred_lap_h5_hw80_s: number | null;
  pit_next_lap_prob: number | null;
}

export interface LapTimelineFrame {
  lap_number: number;
  track_status: TrackStatus;
  track_temp: number;
  rainfall: number;
  sc_hazard_next5: number | null;
  cars: LapTimelineCarFrame[];
}

export interface ScoredExAnteLapPoint {
  issue_lap: number;
  target_lap: number;
  compound: string;
  actual_lap_s: number;
  m1_pred_s: number;
  hybrid_pred_s: number;
  aci_lo80_s: number;
  aci_hi80_s: number;
  inside_80: boolean;
}

export interface KeyRaceEvent {
  lap_number: number;
  kind: "PENALTY" | "SAFETY_CAR" | "PIT_STOP";
  label: string;
}

export interface SimRolloutSummary {
  driver_number: number;
  driver_code: string;
  action_label: "ACTUAL_PIT_LAP_SIMULATED" | "SIMULATED_COUNTERFACTUAL";
  candidate_pit_lap: number | null;
  next_compound: DryCompound | null;
  n_rollouts: number;
  horizon_end_lap: number;
  runtime_ms: number;
  expected_finish_pos: number;
  p10_finish_pos: number;
  p50_finish_pos: number;
  p90_finish_pos: number;
  expected_points: number;
  prob_win: number;
  prob_podium: number;
  prob_points: number;
  finish_pos_probs: Record<string, number>;
  expected_gap_to_winner_s: number;
  expected_traffic_delay_s: number;
  prob_sc_pit_discount: number;
  rival_cover_rate: number;
}

export interface SensitivityEntry {
  perturbation: string;
  best_pit_lap: number | null;
  best_expected_points: number;
  delta_best_points_vs_baseline: number;
  optimal_lap_shift: number;
}

export interface PitWindowRegretCurve {
  session_key: number;
  year: number;
  circuit: string;
  driver_number: number;
  driver_code: string;
  decision_lap: number;
  actual_pit_lap: number | null;
  horizon_end_lap: number;
  n_rollouts: number;
  best_pit_lap: number | null;
  best_expected_points: number;
  options: SimRolloutSummary[];
  regret_points_by_option: number[];
  prob_better_pos_than_actual_by_option: number[];
  sensitivity: SensitivityEntry[];
}

export interface JointStrategyOption {
  plan_label: string;
  stop1_lap: number;
  stop1_compound: DryCompound;
  stop2_lap: number | null;
  stop2_compound: DryCompound | null;
  expected_finish_pos: number;
  expected_points: number;
  prob_podium: number;
  expected_traffic_delay_s: number;
}

export interface SimCarInitialState {
  driver_number: number;
  driver_code: string;
  team_name: string;
  lap_number: number;
  cum_time_s: number;
  compound: string;
  tyre_age: number;
  stint_number: number;
  stops_completed: number;
  used_soft: boolean;
  used_medium: boolean;
  used_hard: boolean;
  used_wet_ever?: boolean;
  start_compound: string;
  alpha_mean: number;
  alpha_std: number;
  beta_mean: number;
  beta_std: number;
  alpha_beta_cov: number;
  unserved_penalty_s: number;
  has_unserved_drive_through: boolean;
  st_speed_kph: number;
  pace_drop_last_3: number;
  stuck_in_traffic_laps: number;
  last_pit_lap: number;
}

export interface SimInitialGrid {
  session_key: number;
  year: number;
  circuit: string;
  decision_lap: number;
  total_laps: number;
  track_temp: number;
  rainfall: number;
  is_neutralized_now: boolean;
  laps_since_neutralized: number;
  circuit_overtake_rate: number;
  circuit_sc_rate: number;
  pit_lane_loss_s: number;
  out_lap_penalty_s: number;
  pit_stop_std_s: number;
  out_lap_penalty_std_s: number;
  fuel_burn_s_per_lap: number;
  obs_std_s: number;
  sc_base_per_lap: number;
  wet_to_dry_pace_gain_s: number;
  field_hard_pit_share: number;
  field_medium_pit_share: number;
  compound_offset_vs_medium: Record<string, number>;
  pooled_compound_slope_mean: Record<string, number>;
  pooled_compound_slope_std: Record<string, number>;
  cars: SimCarInitialState[];
}

export interface SimPerturbation {
  compound_offset_shift_s: number;
  sc_hazard_multiplier: number;
  rival_pit_multiplier: number;
  stop_std_multiplier: number;
}

export interface CaseStudyAuditBundle {
  schema_version: string;
  slug: string;
  title: string;
  subtitle: string;
  narrative_tag: string;
  session_key: number;
  year: number;
  circuit: string;
  total_laps: number;
  has_rain: boolean;
  target_driver_number: number;
  target_driver_code: string;
  target_team_name: string;
  decision_lap: number;
  actual_pit_lap: number;
  actual_finish_position: number;
  scored_section_tag: "SCORED_EX_ANTE_VS_ACTUAL";
  scored_target_h5: ScoredExAnteLapPoint[];
  scored_h5_summary: Record<string, number>;
  simulated_section_tag: "SIMULATED_COUNTERFACTUAL_NOT_OBSERVED";
  regret_curve: PitWindowRegretCurve;
  joint_strategy_options: JointStrategyOption[];
  sim_grid: SimInitialGrid | null;
  lap_timeline: LapTimelineFrame[];
  key_events: KeyRaceEvent[];
}
