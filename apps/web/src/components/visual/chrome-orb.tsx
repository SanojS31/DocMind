"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

interface ChromeOrbProps {
  size: number;
  speed?: number;
  className?: string;
}

const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 u_resolution;
uniform float u_time;

// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
    i.y + vec4(0.0, i1.y, i2.y, 1.0)) +
    i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float band(float y, float center, float width) {
  return 1.0 - smoothstep(0.0, width, abs(y - center));
}

// Fake studio environment: bright sky, dark floor, horizontal light strips.
float env(vec3 r) {
  float y = r.y;
  float sky = mix(0.62, 1.0, smoothstep(0.0, 0.7, y));
  float ground = mix(0.0, 0.16, smoothstep(-1.0, -0.05, y));
  float c = mix(ground, sky, smoothstep(-0.03, 0.03, y));
  c += 0.55 * band(y, 0.34, 0.035);
  c -= 0.50 * band(y, 0.12, 0.05);
  c += 0.35 * band(y, -0.22, 0.03);
  c -= 0.20 * band(y, -0.48, 0.08);
  c += 0.45 * (1.0 - smoothstep(0.0, 0.5, length(r.xy - vec2(-0.45, 0.6))));
  return clamp(c, 0.0, 1.0);
}

void main() {
  float s = min(u_resolution.x, u_resolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / (0.5 * s);
  float t = u_time;

  float r = length(uv);
  vec2 dir = r > 0.0001 ? uv / r : vec2(1.0, 0.0);
  float radius = 0.86 + 0.035 * snoise(vec3(dir * 1.2, t * 0.6));
  float px = 2.0 / s;
  float alpha = 1.0 - smoothstep(radius - 1.5 * px, radius, r);
  if (alpha <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 p = uv / radius;
  vec3 n = normalize(vec3(p, sqrt(max(0.0, 1.0 - dot(p, p)))));

  vec3 q = n * 1.6 + vec3(0.0, 0.0, t * 0.5);
  vec3 d = vec3(
    snoise(q),
    snoise(q + vec3(17.1, 3.7, 0.0)),
    snoise(q + vec3(-5.3, 11.9, 0.0))
  );
  n = normalize(n + d * 0.38);

  vec3 incident = vec3(0.0, 0.0, -1.0);
  vec3 rf = reflect(incident, n);
  float ca = cos(t * 0.2);
  float sa = sin(t * 0.2);
  rf.xz = mat2(ca, -sa, sa, ca) * rf.xz;

  float col = env(rf);
  float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  col = mix(col, col * 0.6 + 0.4, fresnel * 0.5);
  col += (hash(gl_FragCoord.xy + fract(t * 7.0) * 100.0) - 0.5) * 0.035;
  col = clamp(col, 0.0, 1.0);

  gl_FragColor = vec4(vec3(col) * alpha, alpha);
}
`;

const STATIC_TIME = 2.0;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function ChromeOrb({ size, speed = 0.3, className = "" }: ChromeOrbProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion() ?? false;
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.style.display = "block";

    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
    const vs = gl && compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = gl && compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl?.createProgram();
    if (!gl || !vs || !fs || !program) {
      setFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    setFallback(false);
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(program, "u_time");
    const uResolution = gl.getUniformLocation(program, "u_resolution");
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);

    const draw = (time: number) => {
      gl.uniform1f(uTime, time);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    container.appendChild(canvas);

    let raf = 0;
    let elapsed = 0;
    let last = 0;
    let onScreen = true;

    const frame = (now: number) => {
      if (last) elapsed += (now - last) / 1000;
      last = now;
      draw(STATIC_TIME + elapsed * speed);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (raf || !onScreen || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    let observer: IntersectionObserver | null = null;
    if (reducedMotion) {
      draw(STATIC_TIME);
    } else {
      observer = new IntersectionObserver(([entry]) => {
        onScreen = entry?.isIntersecting ?? true;
        if (onScreen) start();
        else stop();
      });
      observer.observe(container);
      document.addEventListener("visibilitychange", onVisibility);
      start();
    }

    return () => {
      stop();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }, [size, speed, reducedMotion]);

  return (
    <div
      ref={containerRef}
      aria-hidden
      className={`relative shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      {fallback && (
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              "radial-gradient(circle at 35% 30%, #ffffff 0%, #d4d4d4 22%, #737373 48%, #171717 78%, #404040 100%)",
          }}
        />
      )}
    </div>
  );
}
