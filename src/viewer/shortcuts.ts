// Every keyboard and pointer shortcut of the viewer, in one place: the Shortcuts settings and the
// inspector's short list are drawn from it. Keep it in step with the handlers in main.ts.
import { escapeHtml } from './api'

export const windows = navigator.platform.startsWith('Win')
export const modifier = windows ? 'Ctrl' : '⌘'

export interface Shortcut {
  /** Alternatives, each a combination of keys, e.g. [['/'], ['⌘', 'K']]. */
  keys: string[][]
  label: string
  /** Shown in the inspector's short list too. */
  essential?: boolean
}

export const SHORTCUTS: { group: string; note?: string; items: Shortcut[] }[] = [
  {
    group: 'General',
    items: [
      { keys: [['/'], ['⌘', 'F']], label: 'Find a screen (by name, file or id) or an element (by id)', essential: true },
      { keys: [['?'], ['⌘', '/']], label: 'Show these shortcuts', essential: true },
      { keys: [['⌘', ',']], label: 'Settings' },
      { keys: [['Esc']], label: 'Clear the selection, close a comparison or dialog' }
    ]
  },
  {
    group: 'Canvas',
    items: [
      { keys: [['Scroll'], ['Space', 'Drag']], label: 'Pan', essential: true },
      { keys: [['Pinch'], ['⌘', 'Scroll']], label: 'Zoom', essential: true },
      { keys: [['+'], ['−']], label: 'Zoom in · out' },
      { keys: [['⇧', '1']], label: 'Fit everything', essential: true },
      { keys: [['⇧', '2']], label: 'Zoom to the selection' },
      { keys: [['⇧', '0']], label: 'Actual size (100%)' },
      { keys: [['Double-click']], label: 'Zoom to a screen' },
      { keys: [['[', ']']], label: 'Previous · next page', essential: true }
    ]
  },
  {
    group: 'Screens',
    items: [
      { keys: [['Click']], label: 'Select a screen and the element under the pointer' },
      { keys: [['⌘', 'C']], label: "Copy the selected screen's id, for an agent", essential: true },
      { keys: [['Click id']], label: "Copy a screen's id from its label on the canvas" },
      { keys: [['Drag name']], label: 'Move a screen' },
      { keys: [['I']], label: 'Show or hide the inspector', essential: true }
    ]
  },
  {
    group: 'Play (click-through flows)',
    items: [
      { keys: [['P']], label: 'Play: the selected screen, or the flow starting on this page', essential: true },
      { keys: [['Click']], label: 'Follow a link (elsewhere: show what is clickable)' },
      { keys: [['←']], label: 'Back' },
      { keys: [['→']], label: 'Next, when a screen has one way on' },
      { keys: [['R']], label: 'Restart the flow' },
      { keys: [['H']], label: 'Show what is clickable' },
      { keys: [['Esc']], label: 'Leave Play mode' }
    ]
  },
  {
    group: 'Comparing versions',
    items: [
      { keys: [['Pinch'], ['⌘', 'Scroll']], label: 'Zoom both sides together' },
      { keys: [['+'], ['−']], label: 'Zoom in · out' },
      { keys: [['Scroll'], ['Drag']], label: 'Move around, both sides together' },
      { keys: [['Double-click']], label: 'Zoom in there · back to fit' },
      { keys: [['⇧', '1']], label: 'Fit' },
      { keys: [['⇧', '0']], label: 'Actual size (100%)' }
    ]
  },
  {
    group: 'Find a screen',
    items: [
      { keys: [['↑'], ['↓']], label: 'Move through the results' },
      { keys: [['↵']], label: 'Go to the screen' },
      { keys: [['Esc']], label: 'Close the search' }
    ]
  },
  {
    group: 'Flechita app',
    note: windows ? 'In the Windows app only' : 'In the macOS app only',
    items: [
      { keys: [['⌘', 'O']], label: 'Open a document' },
      { keys: [['⌘', 'I']], label: 'Import a .pen file' },
      { keys: [['⌘', 'R']], label: 'Reload' },
      { keys: windows ? [['F11']] : [['⌃', '⌘', 'F']], label: 'Full screen' },
      { keys: [['⌘', 'W']], label: 'Close the open document (on Recent, the window)' },
      { keys: [['⇧', '⌘', 'W']], label: 'Close the window' }
    ]
  }
]

export function keysHtml(s: Shortcut): string {
  return s.keys.map((combo) => combo.map((k) => `<kbd>${escapeHtml(k === '⌘' ? modifier : windows && k === '⇧' ? 'Shift' : k)}</kbd>`).join('')).join('<span class="key-or">or</span>')
}

export const essentials = () => SHORTCUTS.flatMap((g) => g.items.filter((s) => s.essential))
