import { ref } from 'vue'

export const themeLabels = { auto: '按时间', system: '跟随系统', light: '浅色', dark: '深色' } as const
export type Theme = keyof typeof themeLabels

function saved(): Theme {
  try {
    const value = localStorage.getItem('kotoba-theme')
    return value && Object.hasOwn(themeLabels, value) ? value as Theme : 'auto'
  } catch { return 'auto' }
}

export const theme = ref<Theme>(saved())

export function setTheme(value: Theme) {
  theme.value = value
  try { localStorage.setItem('kotoba-theme', value) } catch { /* 只在本次会话生效 */ }
}
