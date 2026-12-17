"use client";

import { useRef, useEffect } from "react";
import gsap from "gsap";

export function GradientOrb() {
  const orbRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!orbRef.current) return;

    gsap.to(orbRef.current, {
      y: -12,
      duration: 3,
      ease: "sine.inOut",
      yoyo: true,
      repeat: -1,
    });

    gsap.to(orbRef.current, {
      rotation: 360,
      duration: 20,
      ease: "none",
      repeat: -1,
    });
  }, []);

  return (
    <div
      ref={orbRef}
      className="mx-auto mb-8 h-32 w-32 rounded-full"
      style={{
        background:
          "radial-gradient(circle at 30% 30%, #fecdd3, #c4b5fd, #93c5fd, #fbcfe8)",
        filter: "blur(1px)",
        opacity: 0.85,
      }}
    />
  );
}
