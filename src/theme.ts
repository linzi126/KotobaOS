import { ref } from 'vue'

export const themeLabels = { system: '跟随系统', light: '浅色', dark: '深色' } as const
export type Theme = keyof typeof themeLabels

function saved(): Theme {
  try {
    const value = localStorage.getItem('kotoba-theme')
    // 没选过时默认浅色；选过「跟随系统」「深色」的保留。
    return value === 'system' || value === 'dark' ? value : 'light'
  } catch { return 'light' }
}

export const theme = ref<Theme>(saved())

export function setTheme(value: Theme) {
  theme.value = value
  try { localStorage.setItem('kotoba-theme', value) } catch { /* 只在本次会话生效 */ }
}
