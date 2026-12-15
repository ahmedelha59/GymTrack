// GymTrack: #/plan/import/<name> opens the import sheet for a plan the app carries
// (lib/olympia-plan.js BUILT_IN_PLANS), over the Plan screen. An unknown name just lands on Plan.
// ?start=l2 starts its loop at that session rather than the first.
import { useEffect } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { parsePlan } from '../lib/plan-share.js'
import { BUILT_IN_PLANS } from '../lib/olympia-plan.js'
import { planImportSheet } from '../sheets.jsx'

// React's development double mount (and a quick second visit) would stack two sheets: one per moment.
let openedAt = 0

export default function PlanImportRoute() {
  const { name } = useParams()
  const [params] = useSearchParams()
  const start = params.get('start') || ''
  useEffect(() => {
    const plan = BUILT_IN_PLANS[name]
    if (!plan || Date.now() - openedAt < 1500) return
    openedAt = Date.now()
    const bundle = parsePlan(plan, useStore.getState().S.unit || 'kg')
    // ?start=<routine id> begins the loop at that session (lib/plan-share.js applyPlanRotation).
    if (start && plan.routines.some(r => r.id === start)) bundle.start = start
    planImportSheet(bundle)
  }, [name, start])
  return <Navigate to="/plan" replace />
}
