"use client";

import { useEffect, useMemo, useRef, type PointerEvent, type RefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer, MeshTransmissionMaterial } from "@react-three/drei";
import { Quaternion, Vector3, type Mesh } from "three";
import { createCrystalGeometry } from "./crystal-geometry";
import type { CrystalTone } from "./crystal-orb";
import { createGlassBackdrop } from "./glass-backdrop";

export type CrystalQuality = "high" | "low";

interface Spin {
  dragging: boolean;
  lastX: number;
  lastY: number;
  lastTime: number;
  /** Drag distance (radians) not yet applied by the frame loop. */
  pendingPitch: number;
  pendingYaw: number;
  /** Angular velocity in radians per second, kept after release for the throw. */
  vx: number;
  vy: number;
}

const IDLE_SPEED = 0.18;
const DRAG_RADIANS_PER_PX = 0.008;
/** How quickly a throw slows down, per second. */
const DAMPING = 3;
/** Holding still this long before letting go cancels the throw. */
const THROW_WINDOW_MS = 80;

const Y_AXIS = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

const GLASS = {
  "dark-bg": { color: "#f5f5f5", attenuationColor: "#ffffff", thickness: 1.2 },
  // Smoked: clear glass would vanish on a white page.
  "light-bg": {
    color: "#e5e5e5",
    attenuationColor: "#3a3a3a",
    attenuationDistance: 0.6,
    thickness: 0.08,
  },
} as const;

/** Low quality swaps the glass for polished metal, which needs no refraction pass. */
const METAL = { "dark-bg": "#ffffff", "light-bg": "#8c8c8c" } as const;

/** The refraction buffer is re-rendered every frame, so small orbs get a small one. */
function Glass({ tone, resolution }: { tone: CrystalTone; resolution: number }) {
  const backdrop = useMemo(() => createGlassBackdrop(tone), [tone]);
  useEffect(() => () => backdrop.dispose(), [backdrop]);
  return (
    <MeshTransmissionMaterial
      background={backdrop}
      {...GLASS[tone]}
      transmission={1}
      roughness={0.02}
      ior={1.5}
      clearcoat={1}
      backside
      backsideThickness={0.6}
      chromaticAberration={0}
      anisotropy={0}
      distortion={0}
      samples={6}
      resolution={resolution}
      flatShading
    />
  );
}

function Crystal({
  tone,
  quality,
  resolution,
  spin,
  idle,
}: {
  tone: CrystalTone;
  quality: CrystalQuality;
  resolution: number;
  spin: RefObject<Spin>;
  idle: boolean;
}) {
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => createCrystalGeometry(), []);
  const turn = useMemo(() => new Quaternion(), []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, rawDelta) => {
    const m = mesh.current;
    const s = spin.current;
    if (!m) return;
    const delta = Math.min(rawDelta, 0.05);

    let yaw: number;
    let pitch: number;
    if (s.dragging) {
      // Follow the pointer exactly while held.
      yaw = s.pendingYaw;
      pitch = s.pendingPitch;
      s.pendingYaw = 0;
      s.pendingPitch = 0;
    } else {
      const decay = Math.exp(-DAMPING * delta);
      s.vx *= decay;
      s.vy *= decay;
      yaw = s.vy * delta + (idle ? IDLE_SPEED * delta : 0);
      pitch = s.vx * delta;
    }
    // World-space rotation: dragging right always turns the visible front to the right.
    if (yaw) m.quaternion.premultiply(turn.setFromAxisAngle(Y_AXIS, yaw));
    if (pitch) m.quaternion.premultiply(turn.setFromAxisAngle(X_AXIS, pitch));
  });

  return (
    <mesh ref={mesh} geometry={geometry} rotation={[0.35, 0.6, 0]}>
      {quality === "high" ? (
        <Glass tone={tone} resolution={resolution} />
      ) : (
        <meshPhysicalMaterial color={METAL[tone]} metalness={1} roughness={0.1} flatShading />
      )}
    </mesh>
  );
}

/** A white room with black strips, so facet edges read as dark lines on a white page. */
function LightStudio() {
  return (
    <Environment resolution={256} environmentIntensity={2}>
      <color attach="background" args={["#a3a3a3"]} />
      {/* Bright and black strips side by side: neighbouring facets land on one or the other. */}
      {[-3, -1, 1, 3].map((x) => (
        <group key={x}>
          <Lightformer color="#000000" position={[x, 0, 4]} scale={[0.6, 8, 1]} />
          <Lightformer intensity={4} position={[x + 1, 0, 4]} scale={[0.5, 8, 1]} />
          <Lightformer color="#000000" position={[x, 0, -4]} scale={[0.8, 8, 1]} />
        </group>
      ))}
      {[-4, 4].map((x) => (
        <group key={x}>
          <Lightformer color="#000000" position={[x, 0, 1]} scale={[1.2, 8, 1]} />
          <Lightformer color="#000000" position={[x, 0, -1.6]} scale={[0.8, 8, 1]} />
        </group>
      ))}
      <Lightformer color="#000000" position={[0, -4, 0]} scale={[8, 3, 1]} />
      <Lightformer intensity={4} position={[0, 4, 1]} scale={[6, 3, 1]} />
    </Environment>
  );
}

/** A white photo studio around the crystal, so every facet has something bright to reflect. */
function DarkStudio() {
  return (
    // three ignores a material's envMapIntensity for scene lighting, so the boost is set here.
    <Environment resolution={256} environmentIntensity={2.5}>
      <color attach="background" args={["#262626"]} />
      {/* Softbox above, split by gaps so neighbouring facets catch different parts of it. */}
      {[-2.6, 0, 2.6].map((z) => (
        <Lightformer key={z} form="rect" intensity={3} position={[0, 4, z]} scale={[7, 1.5, 1]} />
      ))}
      {[-4, 4].map((x) => (
        <group key={x}>
          <Lightformer form="rect" intensity={4} position={[x, 0, 1.6]} scale={[0.7, 7, 1]} />
          <Lightformer form="rect" intensity={2} position={[x, 0, -1.2]} scale={[0.5, 7, 1]} />
        </group>
      ))}
      <Lightformer form="ring" intensity={3} position={[0, 0, -4]} scale={3.5} />
      <Lightformer form="rect" intensity={3} position={[1.6, 1.8, 4.5]} scale={[0.5, 3, 1]} />
      <Lightformer form="rect" intensity={2} position={[-1.8, -2.6, 4]} scale={[2.4, 0.4, 1]} />
    </Environment>
  );
}

export default function CrystalScene({
  tone,
  quality,
  size,
  reducedMotion,
}: {
  tone: CrystalTone;
  quality: CrystalQuality;
  size: number;
  reducedMotion: boolean;
}) {
  const spin = useRef<Spin>({
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    pendingPitch: 0,
    pendingYaw: 0,
    vx: 0,
    vy: 0,
  });

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    Object.assign(spin.current, {
      dragging: true,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: performance.now(),
      pendingPitch: 0,
      pendingYaw: 0,
      vx: 0,
      vy: 0,
    });
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const s = spin.current;
    if (!s.dragging) return;
    const now = performance.now();
    const dt = Math.max((now - s.lastTime) / 1000, 1 / 240);
    const pitch = (e.clientY - s.lastY) * DRAG_RADIANS_PER_PX;
    const yaw = (e.clientX - s.lastX) * DRAG_RADIANS_PER_PX;
    s.pendingPitch += pitch;
    s.pendingYaw += yaw;
    // Smoothed, so one jittery event does not decide the throw.
    s.vx = s.vx * 0.5 + (pitch / dt) * 0.5;
    s.vy = s.vy * 0.5 + (yaw / dt) * 0.5;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    s.lastTime = now;
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const s = spin.current;
    s.dragging = false;
    if (reducedMotion || performance.now() - s.lastTime > THROW_WINDOW_MS) {
      s.vx = 0;
      s.vy = 0;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  return (
    <div
      className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <Canvas
        // No tone mapping: it would turn the pure white highlights grey.
        flat
        camera={{ position: [0, 0, 3.4], fov: 40 }}
        dpr={quality === "high" ? [1, 2] : [1, 1.5]}
        gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
        aria-hidden
      >
        <Crystal
          tone={tone}
          quality={quality}
          resolution={size <= 160 ? 256 : 1024}
          spin={spin}
          idle={!reducedMotion}
        />
        {tone === "light-bg" ? <LightStudio /> : <DarkStudio />}
      </Canvas>
    </div>
  );
}
