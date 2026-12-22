import { expect, test } from 'vitest'
import { sceneMark } from '../src/data/scenes'

test('场景标记：默认场景用汉字，没选过的取名称首字，自己填的原样显示', () => {
  expect(sceneMark('🍜', '餐厅')).toBe('食')
  expect(sceneMark('📁', '美容院')).toBe('美')
  expect(sceneMark('', '美容院')).toBe('美')
  expect(sceneMark('💇', '美容院')).toBe('💇')
  expect(sceneMark('髪', '美容院')).toBe('髪')
})
