// GymTrack: our own drawing of a machine (lib/machine-diagrams.js, one per kind): the frame in
// grey, the person in the text colour, the part that moves in the accent with its arrow. The
// load at the left is only drawn when the maker's page says which one it is.
import { drawingOf } from '../lib/machines.ts'
import './machines.css'

export default function MachineDiagram({ kind, load = '' }) {
  const g = drawingOf(kind)
  if (!g) return null
  return <svg className="mdg" viewBox={load && kind !== 'SM' ? '0 0 100 100' : '14 0 92 100'} aria-hidden="true">
    {kind !== 'SM' && load === 's' && <><path className="m" d="M5 34H19V90H5Z" /><path className="w" d="M8 44H16M8 53H16M8 62H16M8 71H16M8 80H16" /></>}
    {kind !== 'SM' && load === 'p' && <><circle className="pl" cx="12" cy="62" r="10" /><circle className="m" cx="12" cy="62" r="2.5" /></>}
    <path className="m" d={g.m} />
    {g.p && <path className="p" d={g.p} />}
    <path className="b" d={g.b} />
    <circle className="h" cx={g.h[0]} cy={g.h[1]} r="6.5" />
    {g.r && <path className="r" d={g.r} />}
    <path className="a" d={g.a} />
  </svg>
}
