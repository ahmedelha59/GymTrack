// GymTrack: the number of the newest What's new batch (components/GymTrackNews.jsx). A profile
// whose S.newsSeen is below it gets the sheet once on Home, so every release that ships something
// worth telling bumps it along with a new entry in RELEASES there. A new profile starts at it
// (store/useStore.js): it gets the tour, not the list of what changed.
export const NEWS = 2
