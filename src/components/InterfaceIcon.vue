<script setup lang="ts">
const paths = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  inbox: 'M4 4h16l2 10v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-5zm-2 10h6l1 3h6l1-3h6',
  books: 'M4 5h4v15H4zm6 0h4v15h-4zm6 1 3-1 4 14-3 1z',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM15.5 8.5l-2 5-5 2 2-5z',
  study: 'm13 2-8 12h6l-1 8 9-12h-7z',
  chart: 'M3 4v16h18M7 15l4-4 4 2 5-6m-4 0h4v4',
  backup: 'M12 3v12m-4-4 4 4 4-4M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19m12-7a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  more: 'M4 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0zm7 0a1 1 0 1 0 2 0 1 1 0 0 0-2 0zm7 0a1 1 0 1 0 2 0 1 1 0 0 0-2 0z',
  close: 'm6 6 12 12M18 6 6 18',
  retry: 'M3 12a9 9 0 1 1 2.6 6.4M3 12V5m0 7h7',
  plus: 'M12 5v14M5 12h14',
  play: 'M8 5l12 7-12 7z',
  update: 'M20 11a8 8 0 0 0-14.3-4.9L4 8m0-4v4h4m-4 5a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4',
} as const

defineProps<{ name: keyof typeof paths }>()
</script>

<template>
  <svg aria-hidden="true" class="interface-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]" /></svg>
</template>
