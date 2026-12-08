<script setup lang="ts">
import { isBasicAdmin } from '../../services/admin'
import ActivitiesPage from './ActivitiesPage.vue'
import BasicActivitiesPage from './BasicActivitiesPage.vue'
</script>

<template>
  <BasicActivitiesPage v-if="isBasicAdmin" />
  <ActivitiesPage v-else />
</template>
