/**
 * Phones a screen can be designed for. A screen whose header names a `device` gets that device's
 * frame size, safe areas (as CSS variables and Tailwind spacing) and the system chrome the
 * screen's app does not draw itself: status bar, Dynamic Island or camera, home indicator or
 * gesture bar. Flechita draws the chrome over the screen; the screen's markup is only the app.
 *
 * Sizes are in points (iOS) and dp (Android). iPhones from Apple's iOS 26 safe areas; the Pixel
 * measured on the Android 15 emulator (1080×2424 at 420 dpi: status bar 142px, gesture bar 63px).
 */

export type Platform = 'ios' | 'android'

export interface Device {
  id: string
  name: string
  platform: Platform
  width: number
  height: number
  /** Top safe area: content starts below it. Larger than the status bar on iPhones. */
  safeTop: number
  /** Bottom safe area: the home indicator or the gesture bar. */
  safeBottom: number
  /** Height of the status bar's row of time and icons. */
  statusBar: number
  /** Minimum touch target, by the platform's guidelines (HIG 44pt, Material 48dp). */
  touchTarget: number
}

const iphone = (id: string, name: string, width: number, height: number, safeTop = 62): Device => ({
  id,
  name,
  platform: 'ios',
  width,
  height,
  safeTop,
  safeBottom: 34,
  statusBar: 54,
  touchTarget: 44
})

export const DEVICES: Device[] = [
  iphone('iphone-17-pro', 'iPhone 17 Pro', 402, 874),
  iphone('iphone-17', 'iPhone 17', 402, 874),
  iphone('iphone-17-pro-max', 'iPhone 17 Pro Max', 440, 956),
  iphone('iphone-air', 'iPhone Air', 420, 912, 68),
  { id: 'pixel-9', name: 'Pixel 9 (Android)', platform: 'android', width: 412, height: 923, safeTop: 54, safeBottom: 24, statusBar: 54, touchTarget: 48 }
]

export const DEVICE_IDS = DEVICES.map((d) => d.id) as [string, ...string[]]

export function findDevice(id: string | undefined | null): Device | undefined {
  if (!id) return undefined
  return DEVICES.find((d) => d.id === id)
}

export function deviceOrThrow(id: string): Device {
  const device = findDevice(id)
  if (!device) throw new Error(`Unknown device "${id}". Devices: ${DEVICE_IDS.join(', ')}.`)
  return device
}

/** One line per device, for tool descriptions and replies. */
export function describeDevices(): string {
  return DEVICES.map((d) => `${d.id}: ${d.name}, ${d.width}×${d.height}, safe area top ${d.safeTop} bottom ${d.safeBottom}`).join('\n')
}

// ---------------------------------------------------------------------------
// Rendering

/** CSS for a device screen: safe-area variables, and the chrome's layer over the frame. */
/** The platform's system font: SF Pro on iOS (installed on Macs and iPhones), Roboto on Android. */
export function systemFont(device: Device): string {
  return device.platform === 'ios' ? `-apple-system,'SF Pro Text','SF Pro',system-ui,sans-serif` : `Roboto,'Google Sans',system-ui,sans-serif`
}

export function deviceCss(device: Device): string {
  return `:root{--safe-top:${device.safeTop}px;--safe-bottom:${device.safeBottom}px;--status-bar:${device.statusBar}px;--font-system:${systemFont(device)}}
body{position:relative}
[data-flechita-chrome]{position:absolute;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden}
[data-flechita-chrome]>*{position:absolute}`
}

/** Tailwind theme keys for the safe areas (`pt-safe-top`, `pb-safe-bottom`, `h-safe-top`…) and `font-system`. */
export function deviceTheme(device: Device): string {
  return `--spacing-safe-top: ${device.safeTop}px;\n--spacing-safe-bottom: ${device.safeBottom}px;\n--spacing-status-bar: ${device.statusBar}px;\n--font-system: ${systemFont(device)};`
}

/**
 * Status bar style: `dark` content (black, for light backgrounds) or `light` (white), from the
 * root's `data-status-bar`, else the theme (dark mode gets light content). `hidden` hides the
 * status bar (full-screen media) but keeps the home indicator.
 */
export type StatusBarStyle = 'dark' | 'light' | 'hidden'

export function statusBarStyle(body: string, theme: Record<string, string>): StatusBarStyle {
  const root = /^\s*<[a-z][^>]*>/i.exec(body)?.[0] ?? ''
  const set = /\bdata-status-bar="(dark|light|hidden)"/.exec(root)?.[1] as StatusBarStyle | undefined
  if (set) return set
  return Object.values(theme).some((v) => v.toLowerCase() === 'dark') ? 'light' : 'dark'
}

/** The system chrome drawn over a device screen. */
export function deviceChrome(device: Device, style: StatusBarStyle): string {
  const color = style === 'light' ? '#fff' : '#000'
  const parts = device.platform === 'ios' ? iosChrome(device, style, color) : androidChrome(device, style, style === 'light' ? '#fff' : '#1d1b20')
  return `<div data-flechita-chrome="${device.id}" aria-hidden="true" style="color:${color}">${parts}</div>`
}

function iosChrome(device: Device, style: StatusBarStyle, color: string): string {
  // The Dynamic Island is hardware: black whatever the content is.
  const island = `<div style="left:50%;top:11px;width:126px;height:37px;margin-left:-63px;border-radius:19px;background:#000"></div>`
  const home = `<div style="left:50%;bottom:8px;width:139px;height:5px;margin-left:-69.5px;border-radius:3px;background:${color}"></div>`
  if (style === 'hidden') return island + home
  // Measured on the iOS 26 simulator: the time centred in the space left of the island, the
  // icons ending 36pt from the right edge, both on a line 32pt from the top.
  const side = (device.width - 126) / 2
  const time = `<div style="left:0;top:21px;width:${side}px;height:22px;padding-left:10px;display:flex;align-items:center;justify-content:center;font:590 17px/22px -apple-system,'SF Pro Text','SF Pro',system-ui,sans-serif;letter-spacing:-0.4px">9:41</div>`
  const icons = `<div style="right:${device.width >= 420 ? 38 : 36}px;top:26px;height:13px;display:flex;gap:6px;align-items:center">
<svg width="19" height="12" viewBox="0 0 19 12" fill="currentColor"><rect x="0" y="7.5" width="3.2" height="4.5" rx="1"/><rect x="5.2" y="5" width="3.2" height="7" rx="1"/><rect x="10.4" y="2.5" width="3.2" height="9.5" rx="1"/><rect x="15.6" y="0" width="3.2" height="12" rx="1"/></svg>
<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 2.4c2.4 0 4.6.9 6.2 2.5.2.2.5.2.7 0l1.2-1.2c.2-.2.2-.5 0-.7C14.6 1.1 11.7 0 8.5 0S2.4 1.1.4 3c-.2.2-.2.5 0 .7l1.2 1.2c.2.2.5.2.7 0C4 3.3 6.1 2.4 8.5 2.4Z"/><path d="M8.5 6.3c1.3 0 2.5.5 3.4 1.3.2.2.5.2.7 0l1.2-1.2c.2-.2.2-.5 0-.7-1.4-1.3-3.3-2-5.3-2s-3.9.7-5.3 2c-.2.2-.2.5 0 .7l1.2 1.2c.2.2.5.2.7 0 .9-.8 2.1-1.3 3.4-1.3Z"/><path d="M10.9 9.5c.2-.2.2-.5 0-.7-.7-.5-1.5-.8-2.4-.8s-1.7.3-2.4.8c-.2.2-.2.5 0 .7l2 2c.2.2.5.2.7 0l2.1-2Z"/></svg>
<svg width="28" height="13" viewBox="0 0 28 13"><rect x=".5" y=".5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity=".35"/><rect x="2" y="2" width="21" height="9" rx="2.5" fill="currentColor"/><path d="M26 4.5v4c.8-.3 1.5-1.1 1.5-2s-.7-1.7-1.5-2Z" fill="currentColor" fill-opacity=".4"/></svg>
</div>`
  return time + island + icons + home
}

function androidChrome(device: Device, style: StatusBarStyle, color: string): string {
  // The handle of gesture navigation: 108×4dp, centred in its 24dp band.
  const handle = `<div style="left:50%;bottom:10px;width:108px;height:4px;margin-left:-54px;border-radius:2px;background:${color}"></div>`
  // The front camera's punch hole, centred in the status bar.
  const camera = `<div style="left:50%;top:15px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:#000"></div>`
  if (style === 'hidden') return camera + handle
  // Measured on the Pixel 9 emulator: time 16dp from the left, icons ending 29dp from the right,
  // both centred 26dp from the top.
  const time = `<div style="left:16px;top:16px;height:20px;display:flex;align-items:center;color:${color};font:500 14px/20px 'Google Sans',Roboto,system-ui,sans-serif;letter-spacing:.1px">9:30</div>`
  const icons = `<div style="right:${device.width - 384}px;top:18px;height:16px;display:flex;gap:3px;align-items:center;color:${color}">
<svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor"><path d="M8 13.5 0 3.6C2.2 1.8 4.9.8 8 .8s5.8 1 8 2.8L8 13.5Z"/></svg>
<svg width="13" height="13" viewBox="0 0 13 13" fill="currentColor"><path d="M13 0v13H0L13 0Z"/></svg>
<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" style="margin-left:4px"><path d="M3 0h4v1.5h1.5c.8 0 1.5.7 1.5 1.5v11.5c0 .8-.7 1.5-1.5 1.5h-7C.7 16 0 15.3 0 14.5V3c0-.8.7-1.5 1.5-1.5H3V0Z"/></svg>
</div>`
  return time + camera + icons + handle
}
