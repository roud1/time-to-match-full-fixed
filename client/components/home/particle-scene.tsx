"use client"

import { useEffect, useRef, type RefObject } from "react"
import { FACES_APART, KAIRO_MARK, PARTICLE_COUNT } from "./particles-data"

/**
 * Home-page animation (full screen, behind the content): pale-violet particles drift across
 * the whole start screen and stream into two profiles. The profiles glide towards each other in
 * one unbroken movement, lifting their chins as they meet, and kiss: the lips glow and the heads
 * sway together. Then the particles flow straight on and re-form into the Kairo heart-hourglass and scatter across the screen again.
 *
 * The scene is centred on `anchorRef` (the free area between headline and timer card).
 * Canvas 2D; pauses when hidden; draws fewer particles on a device that cannot keep up;
 * with "reduce motion" a single still frame (the mark) is drawn.
 */

type Pt = { x: number; y: number; b: number }

function decode(b64: string): Pt[] {
  const bin = atob(b64)
  const out: Pt[] = []
  for (let i = 0; i + 2 < bin.length; i += 3) {
    out.push({
      x: (bin.charCodeAt(i) / 255) * 2 - 1 + (Math.random() - 0.5) / 255,
      y: (bin.charCodeAt(i + 1) / 255) * 2 - 1 + (Math.random() - 0.5) / 255,
      b: bin.charCodeAt(i + 2) / 255,
    })
  }
  return out
}

/* Timeline (seconds). States: S = scattered over the screen, F = faces, M = Kairo mark. */
const T = {
  gatherFrom: 0.2, // the faces start gathering at once (no empty dust at the start)…
  gatherTo: 3.4,
  approachFrom: 2.9, // one continuous glide, no stops…
  approachTo: 6.4,
  leanFrom: 4.6, // …the chins lift during its second half
  kissFrom: 5.6,
  kissPeak: 6.5,
  kissTo: 8.0,
  markFrom: 7.0, // the kiss flows straight into the Kairo mark
  markTo: 8.8,
  scatterFrom: 10.6,
  scatterTo: 12.4,
  loop: 12.8, // …and only a short breath of scattered dust before the next loop
}
/** The still frame drawn with "reduce motion": the Kairo mark. */
const MARK_HOLD_AT = 9.6
/** Faces fit inside the day orbit: the farthest point of the picture is 1.16 scene units away. */
const FIT = 0.86
/** Gap left between the lips at the kiss (scene units). */
const LIP_GAP = 0.025
/** Head tilt at the kiss (radians): both chins lift around the lips so the noses pass each other. */
const LEAN = 0.1

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
/** Soft start and soft landing with no sharp acceleration: used for the gathering. */
const easeGather = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t)
const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const range = (t: number, a: number, b: number) => clamp01((t - a) / (b - a))

export function ParticleScene({
  className,
  anchorRef,
}: {
  className?: string
  anchorRef: RefObject<HTMLElement | null>
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d", { alpha: true })
    if (!ctx) return

    const faces = decode(FACES_APART)
    const mark = decode(KAIRO_MARK)
    const n = PARTICLE_COUNT

    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

    // Scattered state: anywhere on the screen (fractions of the viewport), dim.
    const sx = Float32Array.from({ length: n }, () => rnd())
    const sy = Float32Array.from({ length: n }, () => rnd())
    const sb = Float32Array.from({ length: n }, () => 0.22 + rnd() * 0.45)
    // The man's profile is the left part of the face cloud, the woman's the right part.
    const side = Int8Array.from(faces, (p) => (p.x < -0.02 ? -1 : 1))
    // The lips of each profile (in the source picture the man's lips are higher than hers):
    // his = the front-most point just under his nose, hers = the front-most point under her nose.
    const lipMan = { x: -1, y: 0 }
    const lipWoman = { x: 1, y: 0.14 }
    for (let i = 0; i < n; i++) {
      const p = faces[i]
      if (side[i] < 0 && p.y > -0.03 && p.y < 0.1 && p.x > lipMan.x) {
        lipMan.x = p.x
        lipMan.y = p.y
      }
      if (side[i] > 0 && p.y > 0.1 && p.y < 0.24 && p.x < 0.35 && p.x < lipWoman.x) {
        lipWoman.x = p.x
        lipWoman.y = p.y
      }
    }
    // Where the lips meet: halfway between them, at one height.
    const kissAt = { x: (lipMan.x + lipWoman.x) / 2, y: (lipMan.y + lipWoman.y) / 2 }
    // Each head's full move to the kiss (lips level, a small gap left between them).
    const moveMan = { x: kissAt.x - LIP_GAP / 2 - lipMan.x, y: kissAt.y - lipMan.y }
    const moveWoman = { x: kissAt.x + LIP_GAP / 2 - lipWoman.x, y: kissAt.y - lipWoman.y }
    const markPts = mark.map((p) => ({ x: p.x * 0.42, y: p.y * 0.42 - 0.02, b: 0.55 + p.b * 0.45 }))
    const delay = Float32Array.from({ length: n }, () => rnd())
    const phase = Float32Array.from({ length: n }, () => rnd() * Math.PI * 2)
    const speed = Float32Array.from({ length: n }, () => 0.35 + rnd() * 0.8)
    const size = Float32Array.from({ length: n }, () => 0.7 + Math.pow(rnd(), 4) * 1.1)
    /** Visibility (0…1): particles of a shape fade out softly at the orbit ring. */
    const vis = new Float32Array(n)
    const px = new Float32Array(n)
    const py = new Float32Array(n)
    const pb = new Float32Array(n)

    // Two palettes: warm light that adds up on the dark background, and deep violet ink drawn
    // normally on the light (pale blue) background, where light particles would not show.
    const makeSprite = (core: string, mid: string, edge: string) => {
      const c = document.createElement("canvas")
      c.width = c.height = 32
      const g2 = c.getContext("2d")!
      const grad = g2.createRadialGradient(16, 16, 0, 16, 16, 16)
      grad.addColorStop(0, core)
      grad.addColorStop(0.25, mid)
      grad.addColorStop(1, edge)
      g2.fillStyle = grad
      g2.fillRect(0, 0, 32, 32)
      return c
    }
    const PALETTE = {
      dark: {
        sprite: makeSprite("rgba(255,246,232,1)", "rgba(255,210,170,0.55)", "rgba(255,210,170,0)"),
        dot: ["#ffd2ad", "#ffd2ad", "#fff2d6"],
        glow: ["255,240,222", "255,196,160"],
        mode: "lighter" as GlobalCompositeOperation,
      },
      light: {
        sprite: makeSprite("rgba(194,48,122,0.9)", "rgba(194,48,122,0.4)", "rgba(194,48,122,0)"),
        dot: ["#8a7cb8", "#a3286a", "#1b1630"],
        glow: ["185,167,224", "107,88,168"],
        mode: "source-over" as GlobalCompositeOperation,
      },
    }
    const palette = () =>
      document.documentElement.getAttribute("data-lv-theme") === "light" ? PALETTE.light : PALETTE.dark

    let w = 0
    let h = 0
    let dpr = 1
    // Scene centre and radius in canvas pixels (from the anchor element).
    let cx = 0
    let cy = 0
    let R = 0
    let ring = 0
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      const r = canvas.getBoundingClientRect()
      w = Math.max(1, Math.round(r.width))
      h = Math.max(1, Math.round(r.height))
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const a = anchorRef.current?.getBoundingClientRect()
      if (a && a.width > 0 && a.height > 0) {
        cx = a.left - r.left + a.width / 2
        cy = a.top - r.top + a.height / 2
        R = Math.min(a.width, a.height) / 2
        // The day orbit (the dial inside the anchor) bounds the shapes.
        const dial = anchorRef.current?.querySelector("svg")?.getBoundingClientRect()
        ring = dial && dial.width > 0 ? (dial.width / 2) * 0.92 : R * 0.9
      } else {
        cx = w / 2
        cy = h / 2
        R = Math.min(w, h) / 3
        ring = R * 0.9
      }
    }
    resize()

    let stride = 1
    const draw = (time: number) => {
      const t = time % T.loop
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const scale = Math.min(R * 0.92, ring * FIT)
      const sideLen = R * 2

      // Phase weights.
      const kiss =
        t < T.kissFrom || t > T.kissTo
          ? 0
          : t < T.kissPeak
            ? smooth(range(t, T.kissFrom, T.kissPeak))
            : 1 - smooth(range(t, T.kissPeak, T.kissTo))
      // Approach: a single soft glide (sine ease, no pause); the chins lift in its second half.
      const approach = easeGather(range(t, T.approachFrom, T.approachTo))
      const lean = easeGather(range(t, T.leanFrom, T.approachTo))
      const tilt = LEAN * lean
      // Both heads sway gently together while they kiss (and settle back).
      const swayX = Math.sin(t * 2.1) * 0.012 * kiss
      const swayY = Math.sin(t * 1.6 + 0.8) * 0.008 * (lean - range(t, T.markFrom, T.markTo))
      const cosT = Math.cos(tilt)
      const sinT = Math.sin(tilt)
      const toMark = range(t, T.markFrom, T.markTo)
      const toScatter = range(t, T.scatterFrom, T.scatterTo)
      const gather = range(t, T.gatherFrom, T.gatherTo)

      for (let i = 0; i < n; i += stride) {
        // Faces: two rigid profiles gliding towards each other.
        const f = faces[i]
        const sd = side[i]
        // Tilt each head around its own lips (chin up), then glide so that the lips meet.
        const lip = sd < 0 ? lipMan : lipWoman
        const mv = sd < 0 ? moveMan : moveWoman
        const rx = f.x - lip.x
        const ry = f.y - lip.y
        let x = lip.x + (sd < 0 ? rx * cosT + ry * sinT : rx * cosT - ry * sinT)
        let y = lip.y + (sd < 0 ? -rx * sinT + ry * cosT : rx * sinT + ry * cosT)
        x += mv.x * approach + swayX
        y += mv.y * approach
        y += swayY
        let b = f.b
        // The lips light up while kissing.
        if (kiss > 0) {
          const ddx = x - kissAt.x
          const ddy = y - kissAt.y
          b += kiss * 0.6 * Math.exp(-(ddx * ddx + ddy * ddy) / 0.006)
        }
        // Per-particle staggered morphs (gather, mark, scatter).
        const d = delay[i] * 0.45
        const dg = delay[i] * 0.3
        const g = easeGather(clamp01((gather - dg) / (1 - 0.3)))
        const m = easeInOut(clamp01((toMark - d) / (1 - 0.45)))
        const sc = easeInOut(clamp01((toScatter - d) / (1 - 0.45)))
        const mp = markPts[i]
        x += (mp.x - x) * m
        y += (mp.y - y) * m
        b += (mp.b - b) * m
        // Scene → screen pixels.
        let X = cx + x * scale
        let Y = cy + y * scale
        // Scattered over the whole screen (before gathering / after scattering).
        const scattered = t < T.gatherTo ? 1 - g : sc
        const wob = phase[i] + time * speed[i]
        const sX = sx[i] * w + Math.sin(wob) * 14
        const sY = sy[i] * h + Math.cos(wob * 1.3) * 14
        // Inside the shape only: particles beyond the ring fade out (a dithered, soft edge).
        const dist = Math.hypot(X - cx, Y - cy)
        const inside = clamp01((ring * 0.99 - dist) / (ring * 0.1))
        vis[i] = inside + (1 - inside) * scattered
        X += (sX - X) * scattered
        Y += (sY - Y) * scattered
        b += (sb[i] - b) * scattered
        // While gathering, each particle flies along a soft curve instead of a straight line.
        if (t < T.gatherTo && g > 0 && g < 1) {
          const bend = Math.sin(Math.PI * g) * sideLen * 0.12 * (delay[i] - 0.5)
          const ddx = sX - X
          const ddy = sY - Y
          const len = Math.hypot(ddx, ddy) || 1
          X += (-ddy / len) * bend
          Y += (ddx / len) * bend
        }
        // A faint shimmer while a shape holds.
        X += Math.sin(wob) * 0.6
        Y += Math.cos(wob * 1.3) * 0.6
        px[i] = X
        py[i] = Y
        pb[i] = b
      }

      const pal = palette()
      ctx.globalCompositeOperation = pal.mode
      const unit = sideLen / 380
      for (let band = 0; band < 3; band++) {
        ctx.fillStyle = pal.dot[band]
        ctx.globalAlpha = band === 0 ? 0.42 : band === 1 ? 0.78 : 0.9
        for (let i = 0; i < n; i += stride) {
          const bb = pb[i] < 0.33 ? 0 : pb[i] < 0.72 ? 1 : 2
          if (bb !== band || vis[i] < delay[i]) continue
          const s = size[i] * unit * (stride > 1 ? 1.25 : 1)
          ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s)
        }
      }
      ctx.globalAlpha = 0.5
      for (let i = 0; i < n; i += 9) {
        if (pb[i] < 0.8 || vis[i] < delay[i]) continue
        const d = size[i] * unit * 7
        ctx.drawImage(pal.sprite, px[i] - d / 2, py[i] - d / 2, d, d)
      }
      ctx.globalAlpha = 1

      // Kiss: a soft glow that swells where the lips meet, then fades.
      const glow = (x: number, y: number, r: number, alpha: number) => {
        if (alpha <= 0.001) return
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r)
        gr.addColorStop(0, `rgba(${pal.glow[0]},${0.85 * alpha})`)
        gr.addColorStop(0.3, `rgba(${pal.glow[1]},${0.42 * alpha})`)
        gr.addColorStop(1, `rgba(${pal.glow[1]},0)`)
        ctx.fillStyle = gr
        ctx.fillRect(x - r, y - r, r * 2, r * 2)
      }
      // A heartbeat in the kiss glow.
      const beat = 1 + 0.18 * Math.pow(Math.max(0, Math.sin(t * 7.5)), 6)
      glow(cx + (kissAt.x + swayX) * scale, cy + (kissAt.y + swayY) * scale, sideLen * 0.12 * beat, kiss)
      const markGlow = Math.min(range(t, T.markFrom + 0.8, T.markTo + 0.4), 1 - range(t, T.scatterFrom - 0.6, T.scatterFrom + 0.6))
      glow(cx, cy, sideLen * 0.3, 0.32 * markGlow)
      ctx.globalCompositeOperation = "source-over"
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const onResize = () => {
      resize()
      if (reduce) draw(MARK_HOLD_AT)
    }
    window.addEventListener("resize", onResize)
    if (reduce) {
      draw(MARK_HOLD_AT)
      return () => window.removeEventListener("resize", onResize)
    }

    let raf = 0
    let running = false
    let last = performance.now()
    let clock = 0
    let frameMs = 16
    let frames = 0
    const loop = (now: number) => {
      const dt = now - last
      clock += Math.min(0.05, dt / 1000)
      last = now
      frameMs = frameMs * 0.9 + dt * 0.1
      if (++frames > 45 && stride < 3 && frameMs > (stride === 1 ? 24 : 30)) {
        stride++
        frames = 0
      }
      draw(clock)
      raf = requestAnimationFrame(loop)
    }
    const start = () => {
      if (running || document.hidden) return
      running = true
      last = performance.now()
      raf = requestAnimationFrame(loop)
    }
    const stop = () => {
      running = false
      cancelAnimationFrame(raf)
    }
    const onVis = () => (document.hidden ? stop() : start())
    document.addEventListener("visibilitychange", onVis)
    // Layout can settle after fonts/images: re-measure the anchor once more.
    const settle = window.setTimeout(resize, 400)
    draw(0)
    start()
    return () => {
      stop()
      window.clearTimeout(settle)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("resize", onResize)
    }
  }, [anchorRef])

  return <canvas ref={ref} className={className} aria-hidden />
}
