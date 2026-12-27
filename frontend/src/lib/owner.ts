// GymTrack: the sums behind the owner's admin panel (views/Owner.jsx), from what the server sends
// (netlify/admin-core.mjs peopleOf). Pure, so the numbers can be tested.

/** One account. The arrays are the last 30 days, oldest first, today last. */
export type Person = {
  id: string; name: string; h?: string
  /** Days since the account was made, and since they were last here (-1: never). */
  joined: number; last: number
  on: '' | 'on' | 'train'; dev: string; app: boolean; push: boolean
  /** Workouts ever, and by day: workouts, seconds in the app, times opened, Coach requests, dollars. */
  total: number; s: number[]; m: number[]; o: number[]; q: number[]; usd: number[]
  /** Tokens over the 30 days: [new, read from the cache, written to it, answers]. */
  tk: number[]
  /** Suspended; and their own number of Coach requests a day, when one is set. `me`: the owner. */
  off?: boolean; lim?: number; me?: boolean
  by: string; kids: number; pend: number
  sc: number; st: 'never' | 'risk' | 'loyal' | 'reg'
  /** Access given or paid by hand (no `until`: for life), and the card subscription. */
  plan?: { kind: 'gift' | 'hand'; until: string | null }
  sub?: Sub
}
export type Sub = { status: string; per: 'month' | 'year'; eur: number; until: string | null; ending: boolean }
export type Filter = 'all' | 'on' | 'off' | 'loyal' | 'reg' | 'risk' | 'never'
export type Order = 'sc' | 's' | 't' | 'q' | 'kids' | 'new' | 'last'

export const sumOf = (a: number[], n = a.length) => a.slice(-n).reduce((x, y) => x + y, 0)
const total = (list: Person[], f: (p: Person) => number) => list.reduce((x, p) => x + f(p), 0)
/** Someone who opened the app that day, or logged a workout on it. */
const at = (a: number[], i: number) => a[i] ?? 0
const wasIn = (p: Person, i: number) => at(p.o, i) > 0 || at(p.m, i) > 0 || at(p.s, i) > 0

/** Minutes per day in the app, over the days it was opened; null when no day was measured. */
export function minutesADay(list: Person[], days: number): number | null {
  const n = total(list, p => p.m.slice(-days).filter(x => x > 0).length)
  return n ? Math.round(total(list, p => sumOf(p.m, days)) / n / 60) : null
}

export function keyFigures(list: Person[], days: number) {
  return {
    accounts: list.length,
    fresh: list.filter(p => p.joined < days).length,
    active: list.filter(p => p.last >= 0 && p.last < days).length,
    here: list.filter(p => p.on).length,
    training: list.filter(p => p.on === 'train').length,
    workouts: total(list, p => sumOf(p.s, days)),
    minutes: minutesADay(list, days),
    asks: total(list, p => sumOf(p.q, days)),
    usd: total(list, p => sumOf(p.usd, days)),
  }
}

/** One entry per day of the period, oldest first. `ago`: days before today. */
export function byDay(list: Person[], days: number) {
  return Array.from({ length: days }, (_, k) => {
    const i = 30 - days + k
    return { ago: 29 - i, people: list.filter(p => wasIn(p, i)).length, workouts: total(list, p => at(p.s, i)), asks: total(list, p => at(p.q, i)), usd: total(list, p => at(p.usd, i)) }
  })
}

/** Where people stop: accounts, a first workout, three, one this week. Each step is part of the one before but the last. */
export const funnel = (list: Person[]) => [
  list.length,
  list.filter(p => p.total > 0).length,
  list.filter(p => p.total > 2).length,
  list.filter(p => sumOf(p.s, 7) > 0).length,
]

/** Workouts in each of the last four weeks, this one last. */
export const weeksOf = (p: Person) => [0, 1, 2, 3].map(k => sumOf(p.s.slice(2 + k * 7, 9 + k * 7)))

export const matches = (p: Person, f: Filter) => f === 'all' || (f === 'on' ? !!p.on : f === 'off' ? !!p.off : p.st === f)

const plain = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const RANK: Record<Order, (p: Person) => number> = {
  sc: p => p.sc, s: p => sumOf(p.s), t: p => minutesADay([p], 30) ?? 0, q: p => sumOf(p.q), kids: p => p.kids, new: p => -p.joined,
  last: p => (p.last < 0 ? -1e6 : -p.last),
}
/** The accounts to list: a filter, words of the username or the name, and an order. */
export function pick(list: Person[], { filter = 'all', words = '', order = 'sc' }: { filter?: Filter; words?: string; order?: Order } = {}) {
  const w = plain(words.trim())
  return list.filter(p => matches(p, filter) && plain((p.h || '') + ' ' + p.name).includes(w))
    .sort((a, b) => RANK[order](b) - RANK[order](a) || (a.h || a.name).localeCompare(b.h || b.name))
}

/** Who an announcement reaches, as the server works it out (netlify/admin-core.mjs audience). */
export const audience = (list: Person[], to: string) => list.filter(p => p.push && !p.off && (to === 'all' || p.st === to))

/** Those who brought people, the most first, with how many of these did a workout. */
export const referrals = (list: Person[]) => list.filter(p => p.kids > 0)
  .map(p => ({ p, kids: p.kids, train: list.filter(x => x.by === p.id && x.total > 0).length }))
  .sort((a, b) => b.kids - a.kids || b.train - a.train)

/** What the Coach cost since the 1st of the month of `today` ('YYYY-MM-DD'); 30 days at most are known. */
export const monthUsd = (list: Person[], today: string) => total(list, p => sumOf(p.usd, Math.min(30, Number(today.slice(8, 10)) || 30)))

/** People a day, on average over the last 7 full days (as people_a_day in 0016_pro.sql). */
export const averageActive = (list: Person[]) => Math.round(sumOf(byDay(list, 8).slice(0, 7).map(d => d.people)) / 7)

/** What a price could bring in a month. Stripe: 1.5 % + 0.25 € a card payment, 0.7 % of subscriptions. */
export function simulate({ price, active, share }: { price: number; active: number; share: number }) {
  const n = Math.max(1, Math.round(active * share / 100))
  const gross = n * price, fees = n * (price * 0.022 + 0.25), coach = n * 0.15
  return { n, gross, fees, coach, left: gross - fees - coach }
}
/** The year that goes with a price a month: about four months free, ending in ,99. */
export const yearFor = (month: number) => Math.floor(month * 8) + 0.99

/** What the cards bring in a month, a year's price counted by twelfths. Trials pay nothing yet. */
export const monthlyRevenue = (list: Person[]) => total(list, p => (!p.sub || p.sub.status === 'trialing' ? 0 : p.sub.per === 'year' ? p.sub.eur / 12 : p.sub.eur))
