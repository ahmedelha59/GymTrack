import { useEffect, useRef, useState } from 'react'
import { t } from '../lib/i18n.js'
import { decodeSource } from '../lib/scan-web.js'
import { Button } from '../components/ui.jsx'

// Live camera scanner for the browser/PWA (the app build uses ML Kit's own UI instead — see
// lib/scan.js). Opens the rear camera into a <video>, decodes a frame every ~150 ms until a code
// shows up, then hands { value, fmt } to onFound. Cancel (or unmount) stops the camera.
//
// Errors are shown in place rather than thrown: a denied permission or a browser without
// getUserMedia leaves the sheet up with a message, and the add-card form underneath still offers
// photo import and typing.
// GymTrack: `accept` keeps scanning past a code that is not the kind wanted (a food pack's QR when
// the barcode is asked for); `title` and `hint` name what to point at.
export default function CameraScan({ onFound, onCancel, importPhoto = false, onImportError, accept, title, hint, children, hiRes = false }) {
  const videoRef = useRef(null)
  const fileRef = useRef(null)
  const [error, setError] = useState(null)
  // `importPhoto`: with no camera, a screenshot of the code instead (Plan → Scan a QR code has no
  // form underneath that offers it, as the gym check-in does; night QA 146).
  const fromPhoto = async e => {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      const { importCodeFromImage } = await import('../lib/scan.js')
      const code = await importCodeFromImage(file)
      if (code && (!accept || accept(code))) onFound(code)
      else onImportError?.(t('No code found in that image'))
    } catch { onImportError?.(t('Could not read that image')) }
  }

  useEffect(() => {
    let stream = null, timer = null, done = false
    const stop = () => {
      done = true
      if (timer) clearTimeout(timer)
      if (stream) stream.getTracks().forEach(tr => tr.stop())
    }
    ;(async () => {
      // GymTrack: browsers open the camera on https only; say so rather than "no camera".
      if (window.isSecureContext === false) { setError('insecure'); return }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setError('unavailable'); return }
      try {
        // GymTrack: `hiRes` asks for an HD frame: iOS hands out 640×480 otherwise, too coarse for the
        // thin bars of a food barcode a hand's length away.
        stream = await navigator.mediaDevices.getUserMedia({ video: hiRes
          ? { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: 'environment' } }, audio: false })
      } catch (e) {
        setError(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'unavailable')
        return
      }
      if (done) { stream.getTracks().forEach(tr => tr.stop()); return }
      const v = videoRef.current
      if (!v) return
      v.srcObject = stream
      try { await v.play() } catch (e) { /* autoplay policies; the loop below waits for frames */ }
      const tick = async () => {
        if (done) return
        if (v.readyState >= 2) {
          let code = null
          try { code = await decodeSource(v, hiRes ? 1280 : undefined) } catch (e) { /* keep trying */ }
          if (code && !done && (!accept || accept(code))) { stop(); onFound(code); return }
        }
        timer = setTimeout(tick, 150)
      }
      tick()
    })()
    return stop
  }, [onFound, accept, hiRes])

  return <>
    <h3>{title || t('Scan')}</h3>
    {error
      ? <div className="muted small" style={{ marginBottom: 16, lineHeight: 1.5 }}>
          {error === 'insecure' ? t('The camera only works on a secure (https) address.')
            : error === 'denied'
            ? t('Camera access was denied. Allow it in your browser and try again.')
            : t('No camera available here. Import a photo or type the code instead.')}
        </div>
      : <>
          <div className="cam-wrap">
            {/* playsInline keeps iOS from going full-screen; muted satisfies autoplay rules. */}
            <video ref={videoRef} playsInline muted autoPlay />
            <div className="cam-frame" aria-hidden="true" />
          </div>
          <div className="muted small" style={{ textAlign: 'center', margin: '12px 0 16px' }}>{hint || t('Point the camera at the QR code')}</div>
        </>}
    {error && importPhoto && <>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={fromPhoto} />
      <Button variant="primary" icon="image" onClick={() => fileRef.current?.click()} style={{ marginBottom: 8 }}>{t('Import photo')}</Button>
    </>}
    {children}
    <Button variant="tinted" onClick={onCancel}>{t('Cancel')}</Button>
  </>
}
