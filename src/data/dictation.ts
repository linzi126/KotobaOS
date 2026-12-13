import { normalized } from './organize'

function clean(value: string) {
  return normalized(value).replace(/[\p{P}\s]/gu, '')
}

export function answerHints(answer: string) {
  const characters = [...answer.replace(/[\p{P}\s]/gu, '')]
  if (!characters.length) return []
  const length = '字数（不含标点）：' + characters.length
  return characters.length > 1 ? ['开头：' + characters[0], length] : [length]
}

export function gradeDictation(response: string, expression: string, kana: string) {
  const answer = clean(response)
  return Boolean(answer && (answer === clean(expression) || (kana && answer === clean(kana))))
}

type Difference = { kind: 'same' | 'missing' | 'extra' | 'wrong'; expected: string; actual: string }

function align(expected: string[], actual: string[]) {
  if (expected.length > 256 || actual.length > 256) return
  const cost = expected.map(() => new Uint16Array(actual.length + 1))
  cost.push(new Uint16Array(actual.length + 1))
  for (let i = 0; i <= expected.length; i++) cost[i][0] = i
  for (let j = 0; j <= actual.length; j++) cost[0][j] = j
  for (let i = 1; i <= expected.length; i++) {
    for (let j = 1; j <= actual.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + Number(expected[i - 1] !== actual[j - 1]))
    }
  }
  const differences: Difference[] = []
  let i = expected.length
  let j = actual.length
  while (i || j) {
    if (i && j && cost[i][j] === cost[i - 1][j - 1] + Number(expected[i - 1] !== actual[j - 1])) {
      const expectedChar = expected[--i]
      const actualChar = actual[--j]
      differences.push({ kind: expectedChar === actualChar ? 'same' : 'wrong', expected: expectedChar, actual: actualChar })
    } else if (i && cost[i][j] === cost[i - 1][j] + 1) {
      differences.push({ kind: 'missing', expected: expected[--i], actual: '' })
    } else {
      differences.push({ kind: 'extra', expected: '', actual: actual[--j] })
    }
  }
  return { distance: cost[expected.length][actual.length], matches: differences.filter(part => part.kind === 'same').length, differences: differences.reverse() }
}

export function compareDictation(response: string, expression: string, kana: string) {
  const scored = [...new Set([expression, kana].filter(Boolean).map(clean))]
    .map(value => align([...value], [...clean(response)]))
    .filter(value => value !== undefined)
    .sort((left, right) => left.distance - right.distance || right.matches - left.matches)
  return scored[0]?.differences
}
