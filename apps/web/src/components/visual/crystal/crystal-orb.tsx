"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useReducedMotion } from "motion/react";
import type { CrystalQuality } from "./crystal-scene";

const CrystalScene = dynamic(() => import("./crystal-scene"), { ssr: false });

/** The page colour the orb sits on: clear glass for dark pages, smoked glass for white ones. */
export type CrystalTone = "dark-bg" | "light-bg";

type Capability = CrystalQuality | "none";

function detectCapability(): Capability {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return "none";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    return "none";
  }
  // Transmission renders the scene again for every frame; keep it for machines with headroom.
  const cores = navigator.hardwareConcurrency ?? 0;
  return cores > 0 && cores <= 4 ? "low" : "high";
}

/** Shown without WebGL: a still, greyscale stand-in for the crystal. */
function StaticCrystal() {
  return (
    <div
      className="aspect-square w-[70%] rounded-full"
      style={{
        background:
          "radial-gradient(circle at 32% 28%, #ffffff 0%, #d4d4d4 18%, #525252 52%, #171717 78%, #0a0a0a 100%)",
      }}
      aria-hidden
    />
  );
}

interface CrystalOrbProps {
  tone: CrystalTone;
  /** Width and height in CSS pixels. */
  size: number;
  className?: string;
}

export function CrystalOrb({ tone, size, className = "" }: CrystalOrbProps) {
  const reducedMotion = useReducedMotion() ?? false;
  const [capability, setCapability] = useState<Capability | null>(null);

  // three.js is only fetched once the browser is idle, so the orb never delays the page around it.
  useEffect(() => {
    const start = () => setCapability(detectCapability());
    if (typeof window.requestIdleCallback !== "function") {
      const timer = setTimeout(start, 200);
      return () => clearTimeout(timer);
    }
    const handle = window.requestIdleCallback(start, { timeout: 1000 });
    return () => window.cancelIdleCallback(handle);
  }, []);

  return (
    <div
      className={`flex items-center justify-center ${className}`}
      style={{ width: size, height: size, maxWidth: "100%" }}
    >
      {capability === "none" ? (
        <StaticCrystal />
      ) : capability ? (
        <CrystalScene tone={tone} quality={capability} size={size} reducedMotion={reducedMotion} />
      ) : null}
    </div>
  );
}
