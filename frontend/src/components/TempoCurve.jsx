import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { curveSegs, curveEnd, curvePath, levelAt, repStarts, windowSec, yOf } from '../lib/tempo-curve.ts'

/* GymTrack: the tempo as a curve that runs past a bubble, the way gym machines show it. The curve
   is the whole set (lib/tempo-curve.ts); the bubble stays at the same distance from the edge and
   rides up and down with it. `t0` is the moment the first rep starts, null before the launch.
   Drawn each frame straight on the nodes, so React does not render sixty times a second. */

const BUBBLE_AT = 0.3
const PAD = 26
const R = 13

export default function TempoCurve({ steps, t0 }) {
  const id = useId()
  const box = useRef(null)
  const ahead = useRef(null)
  const behind = useRef(null)
  const bubble = useRef(null)
  const [size, setSize] = useState({ w: 340, h: 220 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => { const w = el.clientWidth, h = el.clientHeight; if (w > 0 && h > 0) setSize(s => (s.w === w && s.h === h ? s : { w, h })) }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const key = steps.map(s => s.phase + s.sec).join()
  const g = useMemo(() => {
    const segs = curveSegs(steps)
    const sec = windowSec(segs)
    const b = { pxPerSec: size.w / sec, top: PAD, bottom: size.h - PAD - 14, lead: sec, tail: sec }
    return { segs, b, end: curveEnd(segs), d: curvePath(segs, b), reps: repStarts(segs) }
  }, [key, size.w, size.h])
  const bx = Math.round(size.w * BUBBLE_AT)

  useLayoutEffect(() => {
    let raf = 0
    const draw = () => {
      const t = t0 == null ? 0 : Math.min(g.end, (Date.now() - t0) / 1000)
      const shift = `translate(${(bx - t * g.b.pxPerSec).toFixed(1)} 0)`
      ahead.current?.setAttribute('transform', shift)
      behind.current?.setAttribute('transform', shift)
      bubble.current?.setAttribute('transform', `translate(${bx} ${yOf(levelAt(g.segs, t), g.b).toFixed(1)})`)
      if (t0 != null && t < g.end) raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [t0, g, bx])

  const past = `${id}p`, next = `${id}n`
  return <svg ref={box} className="tempo-curve" viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true">
    <defs>
      <clipPath id={past}><rect x="0" y="0" width={bx} height={size.h} /></clipPath>
      <clipPath id={next}><rect x={bx} y="0" width={Math.max(0, size.w - bx)} height={size.h} /></clipPath>
    </defs>
    <g className="tc-next" clipPath={`url(#${next})`}><g ref={ahead}>
      <path d={g.d} />
      {g.reps.map(r => <text key={r.rep} x={r.at * g.b.pxPerSec + 4} y={size.h - 6}>{r.rep}</text>)}
    </g></g>
    <g className="tc-past" clipPath={`url(#${past})`}><g ref={behind}><path d={g.d} /></g></g>
    <g ref={bubble} className="tc-bubble"><circle r={R + 8} className="halo" /><circle r={R} /></g>
  </svg>
}
