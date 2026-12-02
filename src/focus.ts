export function focusableElements(root?: HTMLElement): HTMLElement[] {
  return [...(root?.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]') ?? [])]
    .filter(el => !el.matches(':disabled') && el.tabIndex >= 0 && !el.closest('[inert]') && el.getClientRects().length > 0)
}
