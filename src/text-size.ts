/** 同一个位置有时是一个词，有时是一整句：按长短分三档字号，长句不再撑满屏幕。 */
export function sizeClass(text: string) {
  const length = [...text].length
  return length > 18 ? 'long' : length > 8 ? 'mid' : ''
}
