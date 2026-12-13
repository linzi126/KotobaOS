declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

declare const __APP_VERSION__: string
declare const __BUILD_TIME__: string
declare module 'piper-plus/wasm/multilingual' {
  const init: () => Promise<unknown>
  export default init
  export class WasmPhonemizer { constructor(config: string) }
}
