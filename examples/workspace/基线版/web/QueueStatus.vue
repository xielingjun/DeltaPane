<template>
  <span>{{ pending }} 个任务排队中</span>
</template>

<script setup lang="ts">
defineProps<{ pending: number }>()
</script>
