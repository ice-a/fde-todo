import type { Settings, UIFont } from './types.ts'
export const fonts: { id: UIFont; name: string; description: string; family: string }[] = [
  { id: 'noto-sans', name: 'Noto Sans 简体', description: '清晰的无衬线字体 · SIL OFL', family: '"FDE Noto Sans", sans-serif' },
  { id: 'wenkai', name: '霞鹜文楷', description: '柔和的楷体字形 · SIL OFL', family: '"FDE WenKai", serif' },
  { id: 'system', name: '系统字体', description: '使用设备默认字体', family: '"Microsoft YaHei UI", sans-serif' },
]
export function applyTypography(settings?: Settings) {
  const font = fonts.find(f => f.id === settings?.font_family) ?? fonts[0]!
  const size = [15, 16, 17].includes(settings?.font_size ?? 15) ? settings?.font_size ?? 15 : 15
  document.documentElement.style.setProperty('--app-font', font.family)
  document.documentElement.style.setProperty('--ui-size', `${size}px`)
  document.documentElement.dataset.font = font.id
}
