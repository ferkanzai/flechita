// The same three edits are replayed in the offline demo and made in Git by check-worktrees.
export const edits = [
  { branch: 'share-copy', screen: 'ntd402', frame: 'revised', from: 'Share sighting', to: 'Preview sharing options' },
  { branch: 'privacy-note', screen: 'shr402', frame: 'privacy', from: 'Share the location?', to: 'Show Acacia Ridge?' },
  { branch: 'main', screen: 'ntd402', frame: 'local', from: 'Share sighting', to: 'Share a link' }
] as const
export type Edit = (typeof edits)[number]

export function applyEdit(html: string, edit: Edit) {
  // Edit only visible copy. Preserve the data-name, ID, destination and transition.
  const source = '>' + edit.from + '<'
  if (html.split(source).length !== 2) throw new Error('Expected one occurrence of ' + edit.from)
  return html.replace(source, '>' + edit.to + '<')
}
