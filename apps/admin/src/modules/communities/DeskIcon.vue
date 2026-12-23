<script setup lang="ts">
const paths = {
  office: 'M2 21h20M5 21V3h9v18m0-13h5v13M8 7h2m-2 4h2m-2 4h2m7-3v1m0 3v1',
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
  gift: 'M2 8h20v4H2ZM4 12v9h16v-9M12 8v13M12 8C1 8 5-4 12 8c7-12 11 0 0 0Z',
  coins: 'M21 6a9 3.5 0 1 1-18 0 9 3.5 0 1 1 18 0ZM3 6v6a9 3.5 0 0 0 18 0V6M3 12v5a9 3.5 0 0 0 18 0v-5',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.5',
  right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', plus: 'M12 4v16M4 12h16',
}
defineProps<{ name:keyof typeof paths }>()
</script>

<template>
  <svg class="desk-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path :d="paths[name]" />
  </svg>
</template>

<style scoped>
.desk-icon { width: 1.22em; height: 1.22em; flex: none; vertical-align: -.2em; }
</style>
