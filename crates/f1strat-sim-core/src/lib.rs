pub mod sim;
pub mod types;

use crate::sim::{simulate_action, sweep_joint_strategies, sweep_pit_window};
use crate::types::{SimInitialGrid, SimPerturbation, TargetPitAction};

pub fn run_action_json(
    grid_json: &str,
    action_json: &str,
    pert_json: Option<&str>,
    n_rollouts: usize,
    seed: u64,
) -> Result<String, String> {
    let grid: SimInitialGrid =
        serde_json::from_str(grid_json).map_err(|e| format!("Invalid grid JSON: {e}"))?;
    let action: TargetPitAction =
        serde_json::from_str(action_json).map_err(|e| format!("Invalid action JSON: {e}"))?;
    let pert: SimPerturbation = match pert_json {
        Some(s) if !s.trim().is_empty() => {
            serde_json::from_str(s).map_err(|e| format!("Invalid perturbation JSON: {e}"))?
        }
        _ => SimPerturbation::default(),
    };
    let summary = simulate_action(&grid, &action, &pert, n_rollouts, seed)?;
    serde_json::to_string(&summary).map_err(|e| format!("Serialize error: {e}"))
}

pub fn run_sweep_pit_json(
    grid_json: &str,
    driver_number: u16,
    candidate_laps_json: &str,
    next_compound: &str,
    actual_pit_lap: Option<i32>,
    pert_json: Option<&str>,
    n_rollouts: usize,
    seed: u64,
    include_sensitivity: bool,
) -> Result<String, String> {
    let grid: SimInitialGrid =
        serde_json::from_str(grid_json).map_err(|e| format!("Invalid grid JSON: {e}"))?;
    let cands: Vec<Option<i32>> = serde_json::from_str(candidate_laps_json)
        .map_err(|e| format!("Invalid candidate laps JSON: {e}"))?;
    let pert: SimPerturbation = match pert_json {
        Some(s) if !s.trim().is_empty() => {
            serde_json::from_str(s).map_err(|e| format!("Invalid perturbation JSON: {e}"))?
        }
        _ => SimPerturbation::default(),
    };
    let curve = sweep_pit_window(
        &grid,
        driver_number,
        &cands,
        next_compound,
        actual_pit_lap,
        &pert,
        n_rollouts,
        seed,
        include_sensitivity,
    )?;
    serde_json::to_string(&curve).map_err(|e| format!("Serialize error: {e}"))
}

pub fn run_sweep_joint_json(
    grid_json: &str,
    driver_number: u16,
    stop1_laps_json: &str,
    stop1_compounds_json: &str,
    stop2_laps_json: Option<&str>,
    stop2_compounds_json: Option<&str>,
    pert_json: Option<&str>,
    n_rollouts: usize,
    seed: u64,
    top_k: usize,
) -> Result<String, String> {
    let grid: SimInitialGrid =
        serde_json::from_str(grid_json).map_err(|e| format!("Invalid grid JSON: {e}"))?;
    let s1_laps: Vec<i32> =
        serde_json::from_str(stop1_laps_json).map_err(|e| format!("Invalid stop1_laps: {e}"))?;
    let s1_comps: Vec<String> = serde_json::from_str(stop1_compounds_json)
        .map_err(|e| format!("Invalid stop1_compounds: {e}"))?;
    let s2_laps: Option<Vec<i32>> = match stop2_laps_json {
        Some(s) if !s.trim().is_empty() && s.trim() != "null" => {
            Some(serde_json::from_str(s).map_err(|e| format!("Invalid stop2_laps: {e}"))?)
        }
        _ => None,
    };
    let s2_comps: Option<Vec<String>> = match stop2_compounds_json {
        Some(s) if !s.trim().is_empty() && s.trim() != "null" => {
            Some(serde_json::from_str(s).map_err(|e| format!("Invalid stop2_compounds: {e}"))?)
        }
        _ => None,
    };
    let pert: SimPerturbation = match pert_json {
        Some(s) if !s.trim().is_empty() => {
            serde_json::from_str(s).map_err(|e| format!("Invalid perturbation JSON: {e}"))?
        }
        _ => SimPerturbation::default(),
    };
    let opts = sweep_joint_strategies(
        &grid,
        driver_number,
        &s1_laps,
        &s1_comps,
        s2_laps.as_deref(),
        s2_comps.as_deref(),
        &pert,
        n_rollouts,
        seed,
        top_k,
    )?;
    serde_json::to_string(&opts).map_err(|e| format!("Serialize error: {e}"))
}

#[cfg(feature = "python")]
mod py_bindings {
    use pyo3::exceptions::PyValueError;
    use pyo3::prelude::*;

    use crate::{run_action_json, run_sweep_joint_json, run_sweep_pit_json};

    #[pyfunction]
    #[pyo3(signature = (grid_json, action_json, n_rollouts=1000, seed=42, pert_json=None))]
    fn simulate_action_json(
        grid_json: &str,
        action_json: &str,
        n_rollouts: usize,
        seed: u64,
        pert_json: Option<&str>,
    ) -> PyResult<String> {
        run_action_json(grid_json, action_json, pert_json, n_rollouts, seed)
            .map_err(PyValueError::new_err)
    }

    #[pyfunction]
    #[pyo3(signature = (grid_json, driver_number, candidate_laps_json, next_compound, actual_pit_lap=None, pert_json=None, n_rollouts=1000, seed=42, include_sensitivity=true))]
    fn sweep_pit_window_json(
        grid_json: &str,
        driver_number: u16,
        candidate_laps_json: &str,
        next_compound: &str,
        actual_pit_lap: Option<i32>,
        pert_json: Option<&str>,
        n_rollouts: usize,
        seed: u64,
        include_sensitivity: bool,
    ) -> PyResult<String> {
        run_sweep_pit_json(
            grid_json,
            driver_number,
            candidate_laps_json,
            next_compound,
            actual_pit_lap,
            pert_json,
            n_rollouts,
            seed,
            include_sensitivity,
        )
        .map_err(PyValueError::new_err)
    }

    #[pyfunction]
    #[pyo3(signature = (grid_json, driver_number, stop1_laps_json, stop1_compounds_json, stop2_laps_json=None, stop2_compounds_json=None, pert_json=None, n_rollouts=300, seed=42, top_k=8))]
    fn sweep_joint_strategies_json(
        grid_json: &str,
        driver_number: u16,
        stop1_laps_json: &str,
        stop1_compounds_json: &str,
        stop2_laps_json: Option<&str>,
        stop2_compounds_json: Option<&str>,
        pert_json: Option<&str>,
        n_rollouts: usize,
        seed: u64,
        top_k: usize,
    ) -> PyResult<String> {
        run_sweep_joint_json(
            grid_json,
            driver_number,
            stop1_laps_json,
            stop1_compounds_json,
            stop2_laps_json,
            stop2_compounds_json,
            pert_json,
            n_rollouts,
            seed,
            top_k,
        )
        .map_err(PyValueError::new_err)
    }

    #[pymodule]
    fn f1strat_sim_core(m: &Bound<'_, PyModule>) -> PyResult<()> {
        m.add_function(wrap_pyfunction!(simulate_action_json, m)?)?;
        m.add_function(wrap_pyfunction!(sweep_pit_window_json, m)?)?;
        m.add_function(wrap_pyfunction!(sweep_joint_strategies_json, m)?)?;
        Ok(())
    }
}

#[cfg(feature = "wasm")]
mod wasm_bindings {
    use wasm_bindgen::prelude::*;

    use crate::{run_action_json, run_sweep_joint_json, run_sweep_pit_json};

    #[wasm_bindgen]
    pub fn simulate_action_json(
        grid_json: &str,
        action_json: &str,
        pert_json: Option<String>,
        n_rollouts: usize,
        seed: u32,
    ) -> Result<String, JsValue> {
        run_action_json(
            grid_json,
            action_json,
            pert_json.as_deref(),
            n_rollouts,
            u64::from(seed),
        )
        .map_err(|e| JsValue::from_str(&e))
    }

    #[wasm_bindgen]
    pub fn sweep_pit_window_json(
        grid_json: &str,
        driver_number: u16,
        candidate_laps_json: &str,
        next_compound: &str,
        actual_pit_lap: Option<i32>,
        pert_json: Option<String>,
        n_rollouts: usize,
        seed: u32,
        include_sensitivity: bool,
    ) -> Result<String, JsValue> {
        run_sweep_pit_json(
            grid_json,
            driver_number,
            candidate_laps_json,
            next_compound,
            actual_pit_lap,
            pert_json.as_deref(),
            n_rollouts,
            u64::from(seed),
            include_sensitivity,
        )
        .map_err(|e| JsValue::from_str(&e))
    }

    #[wasm_bindgen]
    pub fn sweep_joint_strategies_json(
        grid_json: &str,
        driver_number: u16,
        stop1_laps_json: &str,
        stop1_compounds_json: &str,
        stop2_laps_json: Option<String>,
        stop2_compounds_json: Option<String>,
        pert_json: Option<String>,
        n_rollouts: usize,
        seed: u32,
        top_k: usize,
    ) -> Result<String, JsValue> {
        run_sweep_joint_json(
            grid_json,
            driver_number,
            stop1_laps_json,
            stop1_compounds_json,
            stop2_laps_json.as_deref(),
            stop2_compounds_json.as_deref(),
            pert_json.as_deref(),
            n_rollouts,
            u64::from(seed),
            top_k,
        )
        .map_err(|e| JsValue::from_str(&e))
    }
}
