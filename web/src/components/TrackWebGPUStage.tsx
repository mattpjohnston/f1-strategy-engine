import * as stylex from "@stylexjs/stylex";
import { createEffect, createSignal, onSettled } from "solid-js";
import {
  getTeamColor,
  getTrackProfile,
  sampleSplineAtPhase,
  type TrackProfile,
} from "../data/circuits";
import { tokens } from "../styles/tokens.stylex";
import type { CameraMode, LapTimelineFrame } from "../types";

export interface TrackWebGPUStageProps {
  trackSlug: string;
  frame: LapTimelineFrame | null;
  targetDriverNumber: number;
  camMode: CameraMode;
  autoOrbit: boolean;
  rejoinPitLap: number | null;
  rejoinDelayS: number;
  isLightTheme: boolean;
  onModeChange?: (mode: CameraMode) => void;
}

interface Car3DBase {
  group: {
    position: { set: (x: number, y: number, z: number) => void };
    rotation: { y: number };
    visible: boolean;
  };
  bodyMat: { color: { set: (c: string) => void } };
  haloMat: { color: { set: (c: string) => void } };
  driverNumber: number;
}

const styles = stylex.create({
  wrapper: {
    position: "relative",
    width: "100%",
    height: "390px",
    borderRadius: "10px",
    overflow: "hidden",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: "#06080d",
    "@media (max-width: 720px)": {
      height: "290px",
    },
  },
  canvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    touchAction: "none",
    cursor: "grab",
  },
  hudCanvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
  },
  badge: {
    position: "absolute",
    top: "10px",
    right: "10px",
    padding: "4px 9px",
    borderRadius: "999px",
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.04em",
    color: "#27f4d2",
    backgroundColor: "rgba(10, 14, 22, 0.84)",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(39, 244, 210, 0.45)",
    pointerEvents: "none",
    zIndex: 3,
  },
  zoomRow: {
    position: "absolute",
    top: "10px",
    right: "112px",
    display: "flex",
    gap: "4px",
    zIndex: 3,
  },
  zoomBtn: {
    width: "26px",
    height: "24px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(255,255,255,0.22)",
    backgroundColor: "rgba(10, 14, 22, 0.82)",
    color: "#f3f6fb",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
    lineHeight: 1,
  },
});

const WORLD_SCALE = 11.5;

export function TrackWebGPUStage(props: TrackWebGPUStageProps) {
  let glCanvasRef: HTMLCanvasElement | undefined = undefined;
  let hudCanvasRef: HTMLCanvasElement | undefined = undefined;

  const [rendererLabel, setRendererLabel] = createSignal("Initializing GPU...");
  let zoomLevel = 1.0;
  let yawOffset = -0.58;
  let pitchAngle = 0.72;
  let forceRenderFn: (() => void) | null = null;

  onSettled(() => {
    const glCanvas = glCanvasRef;
    const hudCanvas = hudCanvasRef;
    if (!glCanvas || !hudCanvas) return;

    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let dragging = false;
    let lastPtr: { x: number; y: number } | null = null;

    const latest = {
      slug: props.trackSlug,
      frame: props.frame,
      targetDn: props.targetDriverNumber,
      camMode: props.camMode,
      autoOrbit: props.autoOrbit,
      pitLap: props.rejoinPitLap,
      delayS: props.rejoinDelayS,
      isLight: props.isLightTheme,
    };

    const syncLatest = () => {
      latest.slug = props.trackSlug;
      latest.frame = props.frame;
      latest.targetDn = props.targetDriverNumber;
      latest.camMode = props.camMode;
      latest.autoOrbit = props.autoOrbit;
      latest.pitLap = props.rejoinPitLap;
      latest.delayS = props.rejoinDelayS;
      latest.isLight = props.isLightTheme;
    };

    const setCameraPreset = (mode: CameraMode) => {
      if (mode === "top") {
        yawOffset = 0.0;
        pitchAngle = 1.48;
        zoomLevel = 1.02;
      } else if (mode === "chase") {
        yawOffset = 0.28;
        pitchAngle = 0.48;
        zoomLevel = 1.38;
      } else {
        yawOffset = -0.58;
        pitchAngle = 0.72;
        zoomLevel = 1.0;
      }
    };
    setCameraPreset(props.camMode);

    let activeThreeDestroy: (() => void) | null = null;
    let activeRebuildTrack: ((slug: string) => void) | null = null;
    let draw2DFallback: (() => void) | null = null;

    const setupFallback2D = () => {
      setRendererLabel("2D Fallback");
      const ctx = hudCanvas.getContext("2d");
      if (!ctx) return;

      const draw = () => {
        const rect = hudCanvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (hudCanvas.width !== targetW || hudCanvas.height !== targetH) {
          hudCanvas.width = targetW;
          hudCanvas.height = targetH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = rect.width;
        const h = rect.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = latest.isLight ? "#eef2f8" : "#070a10";
        ctx.fillRect(0, 0, w, h);

        const prof = getTrackProfile(latest.slug);
        const project = (pt: { x: number; y: number; z: number }) => {
          const sx = w * 0.5 + pt.x * w * 0.38 * zoomLevel;
          const sy = h * 0.52 - pt.y * h * 0.36 * zoomLevel - pt.z * 26;
          return { x: sx, y: sy };
        };

        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        prof.spline.points.forEach((p, idx) => {
          const q = project(p);
          if (idx === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.strokeStyle = "#263042";
        ctx.lineWidth = 14;
        ctx.stroke();
        ctx.strokeStyle = "#526078";
        ctx.lineWidth = 2;
        ctx.stroke();

        const cars = latest.frame?.cars ?? [];
        const leader = cars[0];
        const leaderPhase = leader
          ? ((((latest.frame?.lap_number ?? 1) * 0.13) % 1) + 1) % 1
          : 0.08;
        cars.slice(0, 20).forEach((c) => {
          const phase = (((leaderPhase - c.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
          const pt = sampleSplineAtPhase(prof, phase);
          const q = project(pt);
          ctx.beginPath();
          ctx.arc(q.x, q.y, c.driver_number === latest.targetDn ? 6 : 4, 0, Math.PI * 2);
          ctx.fillStyle = getTeamColor(c.team_name);
          ctx.fill();
        });
      };
      draw2DFallback = draw;
      draw();
    };

    const initWebGPU = async () => {
      try {
        const [THREE, TSL] = await Promise.all([import("three/webgpu"), import("three/tsl")]);
        if (disposed) return;

        const renderer = new THREE.WebGPURenderer({
          canvas: glCanvas,
          antialias: true,
          alpha: true,
        });
        await renderer.init();
        if (disposed) {
          renderer.dispose();
          return;
        }
        const isGpu =
          typeof (renderer.backend as { isWebGPUBackend?: boolean } | undefined)
            ?.isWebGPUBackend === "boolean" &&
          Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
        setRendererLabel(isGpu ? "WebGPU" : "WebGL 2");

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
        camera.position.set(0, 18, 22);

        const ambient = new THREE.AmbientLight(0xdbeafe, 1.35);
        scene.add(ambient);
        const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
        keyLight.position.set(14, 28, 12);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.0);
        rimLight.position.set(-18, 12, -16);
        scene.add(rimLight);

        const trackGroup = new THREE.Group();
        scene.add(trackGroup);

        const pitGroup = new THREE.Group();
        scene.add(pitGroup);

        // TSL shader node material for animated racing ghost halo (compiles to WGSL / GLSL)
        const ghostPulse = TSL.sin(TSL.time.mul(3.4)).mul(0.35).add(0.85);
        const ghostMat = new THREE.MeshStandardNodeMaterial();
        ghostMat.colorNode = TSL.color(0x38bdf8);
        ghostMat.emissiveNode = TSL.color(0x60a5fa).mul(ghostPulse);
        ghostMat.roughnessNode = TSL.float(0.2);

        const ghostGroup = new THREE.Group();
        const ghostBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.92), ghostMat);
        ghostBody.position.y = 0.12;
        const ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.64, 28), ghostMat);
        ghostRing.rotation.x = -Math.PI / 2;
        ghostRing.position.y = 0.04;
        ghostGroup.add(ghostBody, ghostRing);
        ghostGroup.visible = false;
        scene.add(ghostGroup);

        const carPool: Car3DBase[] = [];
        for (let i = 0; i < 20; i++) {
          const g = new THREE.Group();
          const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x9ca3af,
            roughness: 0.3,
            metalness: 0.45,
          });
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.15, 0.88), bodyMat);
          body.position.y = 0.11;
          const nose = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.34), bodyMat);
          nose.position.set(0, 0.09, 0.5);
          const wing = new THREE.Mesh(
            new THREE.BoxGeometry(0.56, 0.06, 0.18),
            new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 }),
          );
          wing.position.set(0, 0.24, -0.38);
          const haloMat = new THREE.MeshBasicMaterial({ color: 0x27f4d2 });
          const halo = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.48, 24), haloMat);
          halo.rotation.x = -Math.PI / 2;
          halo.position.y = 0.03;
          g.add(body, nose, wing, halo);
          g.visible = false;
          scene.add(g);
          carPool.push({ group: g, bodyMat, haloMat, driverNumber: -1 });
        }

        // Wet weather droplet points (Silverstone rain frames)
        const rainCount = 420;
        const rainPos = new Float32Array(rainCount * 3);
        for (let i = 0; i < rainCount; i++) {
          rainPos[i * 3] = (((i * 73) % 100) / 100 - 0.5) * 28;
          rainPos[i * 3 + 1] = ((i * 29) % 100) / 10;
          rainPos[i * 3 + 2] = (((i * 53) % 100) / 100 - 0.5) * 24;
        }
        const rainGeo = new THREE.BufferGeometry();
        rainGeo.setAttribute("position", new THREE.Float32BufferAttribute(rainPos, 3));
        const rainPoints = new THREE.Points(
          rainGeo,
          new THREE.PointsMaterial({
            color: 0x7dd3fc,
            size: 0.09,
            transparent: true,
            opacity: 0.55,
          }),
        );
        rainPoints.visible = false;
        scene.add(rainPoints);

        const toWorld = (p: { x: number; y: number; z: number }) =>
          new THREE.Vector3(p.x * WORLD_SCALE, p.z * 3.4, -p.y * WORLD_SCALE);

        let builtProfile: TrackProfile = getTrackProfile(latest.slug);
        const buildTrackGeometry = (slug: string) => {
          while (trackGroup.children.length > 0) {
            const child = trackGroup.children.pop();
            if (child && "geometry" in child && child.geometry) {
              (child.geometry as { dispose?: () => void }).dispose?.();
            }
          }
          while (pitGroup.children.length > 0) {
            const child = pitGroup.children.pop();
            if (child && "geometry" in child && child.geometry) {
              (child.geometry as { dispose?: () => void }).dispose?.();
            }
          }

          builtProfile = getTrackProfile(slug);
          const pts = builtProfile.spline.points.map(toWorld);
          const n = pts.length;
          const halfW = 0.62;
          const positions: number[] = [];
          const indices: number[] = [];
          const sectorLines: [number[], number[], number[]] = [[], [], []];

          for (let i = 0; i < n; i++) {
            const p = pts[i];
            const nxt = pts[(i + 1) % n];
            const tan = new THREE.Vector3().subVectors(nxt, p).normalize();
            const side = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(halfW);
            positions.push(p.x - side.x, p.y, p.z - side.z);
            positions.push(p.x + side.x, p.y, p.z + side.z);

            const iNext = (i + 1) % n;
            const v0 = i * 2;
            const v1 = i * 2 + 1;
            const v2 = iNext * 2;
            const v3 = iNext * 2 + 1;
            indices.push(v0, v2, v1, v1, v2, v3);

            const frac = i / n;
            const secIdx =
              frac < builtProfile.sectors[0] ? 0 : frac < builtProfile.sectors[1] ? 1 : 2;
            sectorLines[secIdx].push(p.x, p.y + 0.04, p.z);
          }

          const roadGeo = new THREE.BufferGeometry();
          roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
          roadGeo.setIndex(indices);
          roadGeo.computeVertexNormals();
          const roadMat = new THREE.MeshStandardMaterial({
            color: latest.isLight ? 0x334155 : 0x1b2230,
            roughness: 0.72,
            metalness: 0.1,
            side: THREE.DoubleSide,
          });
          trackGroup.add(new THREE.Mesh(roadGeo, roadMat));

          // TSL animated sector centerline accents (S1 Red / S2 Cyan / S3 Amber)
          const secHex = [0xe8002d, 0x27f4d2, 0xf59e0b];
          sectorLines.forEach((coords, sIdx) => {
            if (coords.length < 6) return;
            const curvePts: InstanceType<typeof THREE.Vector3>[] = [];
            for (let k = 0; k < coords.length; k += 3) {
              curvePts.push(new THREE.Vector3(coords[k], coords[k + 1], coords[k + 2]));
            }
            const tubeGeo = new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3(curvePts, false),
              Math.max(16, curvePts.length),
              0.055,
              6,
              false,
            );
            const secNodeMat = new THREE.MeshStandardNodeMaterial();
            secNodeMat.colorNode = TSL.color(secHex[sIdx]);
            secNodeMat.emissiveNode = TSL.color(secHex[sIdx]).mul(TSL.float(0.65));
            trackGroup.add(new THREE.Mesh(tubeGeo, secNodeMat));
          });

          // Pit lane ribbon
          const pitPts = builtProfile.pitSpline.map(toWorld);
          if (pitPts.length >= 2) {
            const pitGeo = new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3(pitPts, false),
              32,
              0.08,
              6,
              false,
            );
            const pitMat = new THREE.MeshStandardMaterial({
              color: 0x38bdf8,
              emissive: 0x1d4ed8,
              emissiveIntensity: 0.5,
            });
            pitGroup.add(new THREE.Mesh(pitGeo, pitMat));
          }

          // Start/Finish Gantry at index 0
          const p0 = pts[0];
          const p1 = pts[1];
          const sfTan = new THREE.Vector3().subVectors(p1, p0).normalize();
          const sfYaw = Math.atan2(sfTan.x, sfTan.z);
          const gantry = new THREE.Group();
          const bar = new THREE.Mesh(
            new THREE.BoxGeometry(1.45, 0.14, 0.18),
            new THREE.MeshStandardMaterial({ color: 0xe8002d, emissive: 0x991b1b }),
          );
          bar.position.y = 0.85;
          gantry.add(bar);
          gantry.position.copy(p0);
          gantry.rotation.y = sfYaw;
          trackGroup.add(gantry);
        };

        buildTrackGeometry(latest.slug);
        activeRebuildTrack = buildTrackGeometry;

        const resizeAll = () => {
          const rect = glCanvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          renderer.setSize(rect.width, rect.height, false);
          camera.aspect = rect.width / rect.height;
          camera.updateProjectionMatrix();

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const hW = Math.round(rect.width * dpr);
          const hH = Math.round(rect.height * dpr);
          if (hudCanvas.width !== hW || hudCanvas.height !== hH) {
            hudCanvas.width = hW;
            hudCanvas.height = hH;
          }
        };
        resizeAll();
        resizeObserver = new ResizeObserver(resizeAll);
        resizeObserver.observe(glCanvas);

        const screenLabels: { x: number; y: number; text: string; bg: string; fg: string }[] = [];
        let simClock = 0;
        let lastTs = performance.now();

        const renderFrame = (now: number) => {
          if (disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
          lastTs = now;
          simClock += dt;

          if (latest.autoOrbit && !dragging) {
            yawOffset += dt * 0.25;
          }

          const frame = latest.frame;
          const cars = frame?.cars ?? [];
          const prof = builtProfile;
          const isWet = (frame?.rainfall ?? 0) > 0;
          rainPoints.visible = isWet;
          if (isWet) {
            rainPoints.rotation.y = simClock * 0.15;
          }

          const leader = cars[0];
          const basePhase = leader
            ? ((((latest.frame?.lap_number ?? 1) * 0.14 + simClock * 0.045) % 1) + 1) % 1
            : 0.08;

          let targetWorld = new THREE.Vector3(0, 0, 0);
          let hasTarget = false;
          screenLabels.length = 0;

          const count = Math.min(carPool.length, cars.length);
          for (let i = 0; i < carPool.length; i++) {
            const slot = carPool[i];
            if (i >= count) {
              slot.group.visible = false;
              continue;
            }
            const c = cars[i];
            const phase = (((basePhase - c.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
            const nextP = sampleSplineAtPhase(prof, phase + 0.006);
            const curP = sampleSplineAtPhase(prof, phase);
            const wPos = toWorld(curP);
            const wNext = toWorld(nextP);
            const heading = Math.atan2(wNext.x - wPos.x, wNext.z - wPos.z);

            const isTarget = c.driver_number === latest.targetDn;
            slot.group.visible = true;
            slot.group.position.set(wPos.x, wPos.y + 0.05, wPos.z);
            slot.group.rotation.y = heading;
            slot.bodyMat.color.set(getTeamColor(c.team_name));
            slot.haloMat.color.set(isTarget ? "#27f4d2" : "#ffffff");
            (slot.group as { scale?: { setScalar: (v: number) => void } }).scale?.setScalar(
              isTarget ? 1.25 : 0.92,
            );

            if (isTarget) {
              targetWorld = wPos.clone();
              hasTarget = true;
            }

            if (isTarget || i < 4) {
              const proj = wPos
                .clone()
                .add(new THREE.Vector3(0, 0.55, 0))
                .project(camera);
              if (proj.z < 1) {
                screenLabels.push({
                  x: (proj.x * 0.5 + 0.5) * hudCanvas.clientWidth,
                  y: (-proj.y * 0.5 + 0.5) * hudCanvas.clientHeight,
                  text: `P${c.live_position} ${c.driver_code}`,
                  bg: isTarget ? "#0f766e" : "rgba(15, 23, 42, 0.85)",
                  fg: "#f8fafc",
                });
              }
            }
          }

          // Holographic blue pit-rejoin ghost car driven by selected What-If pit lap
          const targetCar = cars.find((c) => c.driver_number === latest.targetDn);
          if (targetCar) {
            const targetPhase =
              (((basePhase - targetCar.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
            const pitPenS =
              (prof.pitLossS || 22.0) + Math.min(8.0, Math.max(0.0, latest.delayS * 0.25));
            const ghostPhase = (((targetPhase - pitPenS / prof.refLapS) % 1) + 1) % 1;
            const gp = toWorld(sampleSplineAtPhase(prof, ghostPhase));
            const gpNext = toWorld(sampleSplineAtPhase(prof, ghostPhase + 0.006));
            ghostGroup.visible = true;
            ghostGroup.position.set(gp.x, gp.y + 0.07, gp.z);
            ghostGroup.rotation.y = Math.atan2(gpNext.x - gp.x, gpNext.z - gp.z);

            const gProj = gp
              .clone()
              .add(new THREE.Vector3(0, 0.72, 0))
              .project(camera);
            if (gProj.z < 1) {
              const lapTag = latest.pitLap ? `L${latest.pitLap} ` : "";
              screenLabels.push({
                x: (gProj.x * 0.5 + 0.5) * hudCanvas.clientWidth,
                y: (-gProj.y * 0.5 + 0.5) * hudCanvas.clientHeight,
                text: `${lapTag}REJOIN (~+${pitPenS.toFixed(0)}s)`,
                bg: "rgba(30, 58, 138, 0.92)",
                fg: "#93c5fd",
              });
            }
          } else {
            ghostGroup.visible = false;
          }

          // Camera positioning
          if (latest.camMode === "chase" && hasTarget) {
            const dist = 7.5 / zoomLevel;
            const cx = targetWorld.x + Math.sin(yawOffset) * dist;
            const cz = targetWorld.z + Math.cos(yawOffset) * dist;
            const cy = targetWorld.y + 4.4 / zoomLevel;
            camera.position.set(cx, cy, cz);
            camera.lookAt(targetWorld);
          } else {
            const dist = 25.0 / zoomLevel;
            const cy = Math.sin(pitchAngle) * dist;
            const horiz = Math.cos(pitchAngle) * dist;
            camera.position.set(Math.sin(yawOffset) * horiz, cy, Math.cos(yawOffset) * horiz);
            camera.lookAt(0, 0.3, 0);
          }

          renderer.render(scene, camera);

          // Draw crisp HUD overlay labels
          const hCtx = hudCanvas.getContext("2d");
          if (hCtx) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const hw = hudCanvas.clientWidth;
            const hh = hudCanvas.clientHeight;
            hCtx.clearRect(0, 0, hw, hh);
            hCtx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, sans-serif";
            hCtx.textBaseline = "middle";

            for (const lbl of screenLabels) {
              if (lbl.x < 10 || lbl.x > hw - 10 || lbl.y < 14 || lbl.y > hh - 14) continue;
              const tw = hCtx.measureText(lbl.text).width + 10;
              hCtx.fillStyle = lbl.bg;
              hCtx.beginPath();
              hCtx.roundRect(lbl.x - tw * 0.5, lbl.y - 9, tw, 18, 4);
              hCtx.fill();
              hCtx.fillStyle = lbl.fg;
              hCtx.textAlign = "center";
              hCtx.fillText(lbl.text, lbl.x, lbl.y);
            }

            hCtx.textAlign = "center";
            hCtx.fillStyle = "rgba(148, 163, 184, 0.82)";
            hCtx.font = "500 10px ui-sans-serif, system-ui, sans-serif";
            for (const c of prof.callouts) {
              const cp = toWorld(sampleSplineAtPhase(prof, c.idxFrac));
              const proj = cp.add(new THREE.Vector3(0, 0.35, 0)).project(camera);
              if (proj.z >= 1) continue;
              const cx = (proj.x * 0.5 + 0.5) * hw;
              const cy = (-proj.y * 0.5 + 0.5) * hh;
              if (cx > 28 && cx < hw - 28 && cy > 26 && cy < hh - 26) {
                hCtx.fillText(c.label, cx, cy);
              }
            }

            hCtx.textAlign = "left";
            hCtx.fillStyle = "rgba(226, 232, 240, 0.84)";
            hCtx.font = "600 11px ui-sans-serif, system-ui, sans-serif";
            hCtx.fillText(
              `${prof.name} | ${prof.lengthKm} | ${isWet ? "Wet Track" : "Dry Grip"}`,
              12,
              18,
            );
            hCtx.fillStyle = "#93c5fd";
            hCtx.fillText("Blue ghost = simulated pit rejoin", 12, hh - 14);
          }

          rafId = requestAnimationFrame(renderFrame);
        };

        forceRenderFn = () => {
          syncLatest();
          if (activeRebuildTrack && builtProfile.slug !== latest.slug) {
            activeRebuildTrack(latest.slug);
          }
        };
        rafId = requestAnimationFrame(renderFrame);

        activeThreeDestroy = () => {
          cancelAnimationFrame(rafId);
          renderer.dispose();
        };
      } catch {
        if (!disposed) {
          setupFallback2D();
        }
      }
    };

    const onDown = (ev: PointerEvent) => {
      dragging = true;
      lastPtr = { x: ev.clientX, y: ev.clientY };
      glCanvas.setPointerCapture(ev.pointerId);
    };
    const onMove = (ev: PointerEvent) => {
      if (!dragging || !lastPtr) return;
      const dx = ev.clientX - lastPtr.x;
      const dy = ev.clientY - lastPtr.y;
      lastPtr = { x: ev.clientX, y: ev.clientY };
      yawOffset += dx * 0.008;
      pitchAngle = Math.max(0.28, Math.min(1.5, pitchAngle + dy * 0.007));
      if (pitchAngle > 1.38) props.onModeChange?.("top");
      draw2DFallback?.();
    };
    const onUp = () => {
      dragging = false;
      lastPtr = null;
    };
    const onDblClick = () => {
      setCameraPreset("3d");
      props.onModeChange?.("3d");
    };

    glCanvas.addEventListener("pointerdown", onDown);
    glCanvas.addEventListener("pointermove", onMove);
    glCanvas.addEventListener("pointerup", onUp);
    glCanvas.addEventListener("pointercancel", onUp);
    glCanvas.addEventListener("dblclick", onDblClick);

    void initWebGPU();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      activeThreeDestroy?.();
      glCanvas.removeEventListener("pointerdown", onDown);
      glCanvas.removeEventListener("pointermove", onMove);
      glCanvas.removeEventListener("pointerup", onUp);
      glCanvas.removeEventListener("pointercancel", onUp);
      glCanvas.removeEventListener("dblclick", onDblClick);
    };
  });

  createEffect(
    () => [props.trackSlug, props.camMode] as const,
    ([slug, mode]) => {
      if (mode === "top") {
        yawOffset = 0.0;
        pitchAngle = 1.48;
        zoomLevel = 1.02;
      } else if (mode === "chase") {
        yawOffset = 0.28;
        pitchAngle = 0.48;
        zoomLevel = 1.38;
      } else {
        yawOffset = -0.58;
        pitchAngle = 0.72;
        zoomLevel = 1.0;
      }
      if (slug) {
        forceRenderFn?.();
      }
    },
  );

  createEffect(
    () =>
      [
        props.frame,
        props.targetDriverNumber,
        props.autoOrbit,
        props.rejoinPitLap,
        props.rejoinDelayS,
        props.isLightTheme,
      ] as const,
    () => {
      forceRenderFn?.();
    },
  );

  return (
    <div {...stylex.attrs(styles.wrapper)}>
      <canvas
        ref={(el) => {
          glCanvasRef = el;
        }}
        {...stylex.attrs(styles.canvas)}
        aria-label="Interactive 3D track"
      />
      <canvas
        ref={(el) => {
          hudCanvasRef = el;
        }}
        {...stylex.attrs(styles.hudCanvas)}
      />
      <div {...stylex.attrs(styles.zoomRow)}>
        <button
          type="button"
          {...stylex.attrs(styles.zoomBtn)}
          title="Zoom in"
          onClick={() => {
            zoomLevel = Math.min(1.85, zoomLevel + 0.14);
            forceRenderFn?.();
          }}
        >
          +
        </button>
        <button
          type="button"
          {...stylex.attrs(styles.zoomBtn)}
          title="Zoom out"
          onClick={() => {
            zoomLevel = Math.max(0.68, zoomLevel - 0.14);
            forceRenderFn?.();
          }}
        >
          -
        </button>
      </div>
      <span id="renderer-badge" class="mono" {...stylex.attrs(styles.badge)}>
        {rendererLabel()}
      </span>
    </div>
  );
}
