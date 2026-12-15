// GymTrack: #/plan/import/<name> opens the import sheet for a plan the app carries
// (lib/olympia-plan.js BUILT_IN_PLANS), over the Plan screen. An unknown name just lands on Plan.
import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { parsePlan } from '../lib/plan-share.js'
import { BUILT_IN_PLANS } from '../lib/olympia-plan.js'
import { planImportSheet } from '../sheets.jsx'

// React's development double mount (and a quick second visit) would stack two sheets: one per moment.
let openedAt = 0

export default function PlanImportRoute() {
  const { name } = useParams()
  useEffect(() => {
    const plan = BUILT_IN_PLANS[name]
    if (!plan || Date.now() - openedAt < 1500) return
    openedAt = Date.now()
    planImportSheet(parsePlan(plan, useStore.getState().S.unit || 'kg'))
  }, [name])
  return <Navigate to="/plan" replace />
}
