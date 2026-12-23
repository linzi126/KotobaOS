<script setup lang="ts">
/** 全站统一的线条图标（24 格、同一粗细），代替随系统变样的 emoji。 */
const paths = {
  plus: 'M12 5v14M5 12h14',
  map: 'M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5M15 6.5V20',
  book: 'M12 6.5C10 5 6.5 4.5 3 5v13.5c3.5-.5 7 0 9 1.5 2-1.5 5.5-2 9-1.5V5c-3.5-.5-7 0-9 1.5Zm0 0V20',
  review: 'M20 11a8 8 0 0 0-14.3-4.9L4 8m0-4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4',
  library: 'M4 6h16M4 12h16M4 18h10',
  sliders: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4',
  speaker: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9a4 4 0 0 1 0 6',
  speaking: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  star: 'm12 4 2.5 5.1 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8L12 4Z',
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  paste: 'M8 5H5v15h14V5h-3M9 3.5h6v3H9zM12 10v6m-2.5-2.5L12 16l2.5-2.5',
  play: 'M8 5.5v13L18.5 12 8 5.5Z',
  pause: 'M8.5 6v12M15.5 6v12',
  previous: 'M17.5 6v12L9 12l8.5-6ZM6.5 6v12',
  next: 'M6.5 6v12l8.5-6-8.5-6ZM17.5 6v12',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6',
  eyeOff: 'M4 4l16 16M9.5 6a9 9 0 0 1 2.5-.5c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6 7.500A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-1M10 10a2.800 2.800 0 0 0 4 4',
  back: 'm14.5 6-6 6 6 6',
}
export type IconName = keyof typeof paths
defineProps<{ name: IconName; filled?: boolean }>()
</script>

<template>
  <svg class="icon" :class="{ filled }" viewBox="0 0 24 24" aria-hidden="true"><path :d="paths[name]" /></svg>
</template>
