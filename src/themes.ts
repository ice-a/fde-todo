import type { ThemeStyle } from './types.ts'

interface Tokens { bg: string; panel: string; sidebar: string; ink: string; muted: string; soft: string; line: string; accent: string; 'accent-soft': string }
export interface ThemeDefinition { id: ThemeStyle; name: string; description: string; light: Tokens; dark: Tokens }
export const themes: ThemeDefinition[] = [
  { id:'forest',name:'松林绿',description:'安静、自然的原始配色',light:{bg:'#ffffff',panel:'#fbfcfa',sidebar:'#f3f5f1',ink:'#293a34',muted:'#748078',soft:'#f4f6f3',line:'#e5eae3',accent:'#176957','accent-soft':'#e5eee8'},dark:{bg:'#1d2421',panel:'#202824',sidebar:'#19201c',ink:'#e0e7e1',muted:'#a0afa5',soft:'#27322b',line:'#354138',accent:'#8bc7af','accent-soft':'#2b4235'} },
  { id:'ocean',name:'海盐蓝',description:'清爽的蓝与冷白',light:{bg:'#ffffff',panel:'#f8fafc',sidebar:'#eff4fa',ink:'#253950',muted:'#6d7e92',soft:'#f0f5fa',line:'#e0e8f1',accent:'#285f9c','accent-soft':'#e1ecf8'},dark:{bg:'#19232f',panel:'#1d2937',sidebar:'#15202b',ink:'#e0e9f4',muted:'#a0b2c7',soft:'#253445',line:'#34485d',accent:'#91bdf0','accent-soft':'#293f59'} },
  { id:'sand',name:'暖砂金',description:'像纸张一样温暖',light:{bg:'#fffdf8',panel:'#fbf7ef',sidebar:'#f4eee2',ink:'#473c2d',muted:'#867760',soft:'#f6f0e5',line:'#e9e0cf',accent:'#8c632b','accent-soft':'#f0e4cd'},dark:{bg:'#29241e',panel:'#2e2820',sidebar:'#221e19',ink:'#eee5d5',muted:'#b9a98f',soft:'#383026',line:'#4d4131',accent:'#dcb579','accent-soft':'#493a26'} },
  { id:'rose',name:'蔷薇红',description:'柔和、克制的暖红',light:{bg:'#fffdfd',panel:'#fcf8f9',sidebar:'#f7eff1',ink:'#47343d',muted:'#8b737d',soft:'#f8f0f3',line:'#eddee4',accent:'#9b4f68','accent-soft':'#f4e1e8'},dark:{bg:'#2a2025',panel:'#30252b',sidebar:'#231b1f',ink:'#efdee6',muted:'#c0a1af',soft:'#392b33',line:'#4c3742',accent:'#e3a0b7','accent-soft':'#4a2e3b'} },
  { id:'graphite',name:'石墨灰',description:'简洁、中性的工作空间',light:{bg:'#ffffff',panel:'#fafafa',sidebar:'#f1f2f3',ink:'#30363b',muted:'#737c84',soft:'#f1f3f4',line:'#e1e5e8',accent:'#475966','accent-soft':'#e3e9ed'},dark:{bg:'#202327',panel:'#25292e',sidebar:'#1a1e21',ink:'#e4e7eb',muted:'#a8b0ba',soft:'#2d3339',line:'#3d454e',accent:'#b5c5d1','accent-soft':'#36434e'} },
  { id:'mint',name:'薄荷青',description:'轻盈明亮的青色',light:{bg:'#fcfefe',panel:'#f5fbfa',sidebar:'#eaf5f2',ink:'#28433f',muted:'#6b8983',soft:'#edf8f5',line:'#dbece7',accent:'#287c72','accent-soft':'#d8eee8'},dark:{bg:'#182725',panel:'#1c2d2a',sidebar:'#14211f',ink:'#dfefea',muted:'#9abbb1',soft:'#243a34',line:'#355149',accent:'#8dd8bf','accent-soft':'#294c40'} },
]
export function setThemeTokens(style: ThemeStyle | undefined, dark: boolean) {
  const theme=themes.find(t=>t.id===style)??themes[0]!
  document.documentElement.dataset.palette=theme.id
  const tokens=dark?theme.dark:theme.light
  for(const [key,value] of Object.entries(tokens)) document.documentElement.style.setProperty(`--${key}`,value)
}
