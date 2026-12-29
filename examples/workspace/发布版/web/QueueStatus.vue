<template>
  <span>待处理 {{ pending }} · 已完成 {{ done }}</span>
</template>

<script setup lang="ts">
defineProps<{ pending: number, done: number }>()
</script>
