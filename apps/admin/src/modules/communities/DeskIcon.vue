<script setup lang="ts">
const paths = {
  close:'M5 5l14 14M5 19 19 5',
  download:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  office: 'M2 8l10-6 10 6H2Zm1 11h18M2 22h20M5 11v5m5-5v5m5-5v5m4-5v5',
  bolt: 'M14 2 4 14h7l-1 8 10-13h-7Z',
  badge: 'M7 3h10q3 0 3 3v12q0 3-3 3H7q-3 0-3-3V6q0-3 3-3Zm1 5h8m-8 4h8m-8 4h4',
  announce: 'M3 10v5h6l11 4V5L9 10H3Zm6 0v5m-4 0 2 6h4l-2-6',
  join: 'M15 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM12 21H3v-2a6 5 0 0 1 6-5h4',
  schedule: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18',
  bell:'M3 18h18l-2-4V9a7 7 0 0 0-14 0v5l-2 4Zm7 3q2 2 4 0',
  logout:'M10 3H4v18h6M9 12h12m-5-5 5 5-5 5',
  external:'M11 4H4v16h16v-7M10 14 21 3m-7 0h7v7',
  check:'M4 13l5 5L20 6',
  lock:'M4 10h16v12H4ZM7 10V7a5 5 0 1 1 10 0v3m-5 5v2',
  book:'M12 5Q7 2 2 4v15q5-2 10 1 5-3 10-1V4q-5-2-10 1v15',
  leaf:'M3 21 17 7m-11 11C-2 6 11 3 21 3c0 13-4 21-15 15Z',
  exchange: 'M4 8h16l-4-4M20 16H4l4 4',
  chair: 'M3 3v17h18M8 15v-4m5 4V5m5 10V8',
  ops: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  members: 'M13 7.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1ZM16 4a4 4 0 0 1 0 7m2 3c2.5.8 4 2.4 4 5v1',
  activity: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M7 3v4m10-4v4M9 15l2 2 4-4',
  circle: 'M14 14a6 6 0 1 1 0-.1ZM22 8a6 6 0 1 1 0-.1Z',
  fees: 'M19 8V4L5 7a2 2 0 0 0-2 2v9q0 2 2 2h16V8H5m16 4h-5a2 2 0 0 0 0 4h5',
  titles: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM11 10a2.4 2.4 0 1 1 0-.1ZM5 16q3-5 7 0m3-7h4m-4 5h3',
  admins: 'M12 2l9 4v6q-1 6-9 10-8-4-9-10V6ZM8 12l3 3 5-6',
  settings: 'M3 5h3m4 0h11M3 12h11m4 0h3M3 19h4m4 0h10M10 5a2 2 0 1 1 0-.1ZM18 12a2 2 0 1 1 0-.1ZM11 19a2 2 0 1 1 0-.1Z',
  service: 'M12 2l9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 20q0-7 8-7t8 7Z',
  computer: 'M3 4h18v13H3Zm9 13v4m-4 0h8',
  refresh: 'M20 9a8.5 8.5 0 1 0 0 6M20 4v5h-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  gift: 'M2 8h20v4H2ZM4 12v9h16v-9M12 8v13',
  coins: 'M21 6a9 3.5 0 1 1-18 0 9 3.5 0 1 1 18 0ZM3 6v6a9 3.5 0 0 0 18 0V6M3 12v5a9 3.5 0 0 0 18 0v-5',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.5',
  right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', plus: 'M12 4v16M4 12h16',
}
const highlights:Partial<Record<keyof typeof paths,string>> = {
  join:'M18 14v8m-4-4h8',
  gift:'M12 8C1 8 5-4 12 8c7-12 11 0 0 0Z',
  schedule:'M7 3v4m10-4v4M5 5h14',
}
defineProps<{ name:keyof typeof paths }>()
</script>

<template>
  <svg class="desk-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path :d="paths[name]" />
    <path v-if="highlights[name]" :d="highlights[name]" stroke="#f2692d" />
  </svg>
</template>

<style scoped>
.desk-icon { width: 1.22em; height: 1.22em; flex: none; vertical-align: -.2em; }
</style>
