/** Keep the same native range, keyboard controls and reveal direction in every viewer. */
export function bindSwipe(range: HTMLInputElement) {
  const surface = range.parentElement!
  const update = () => {
    const percent = range.valueAsNumber
    surface.style.setProperty('--swipe-cut', 100 - percent + '%')
    range.setAttribute('aria-valuetext', percent + '% original, ' + (100 - percent) + '% updated')
  }
  range.addEventListener('input', update)
  update()
  return () => {
    range.value = range.defaultValue
    update()
  }
}
