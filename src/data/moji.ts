// MOJi 辞書：打开官方网页版查看这条表达。不调用 MOJi 的接口，不传输其他内容。
export function mojiUrl(text: string) {
  return 'https://www.mojidict.com/searchText/' + encodeURIComponent(text.trim())
}
