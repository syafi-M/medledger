<script setup>
defineProps({
  mode: {
    type: String,
    required: true,
  },
})

defineEmits(['toggle'])
</script>

<template>
  <button
    type="button"
    class="inline-flex items-center gap-3 rounded-full border border-ink-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-ink-700 transition hover:border-clinical-300 hover:text-clinical-700 dark:border-white/10 dark:bg-ink-900/80 dark:text-ink-200 dark:hover:border-clinical-300/40 dark:hover:text-clinical-200"
    @click="$emit('toggle')"
  >
    <span
      class="flex h-8 w-8 items-center justify-center rounded-full bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-100"
    >
      {{ mode === 'dark' ? '☾' : '☼' }}
    </span>
    <span>{{ mode === 'dark' ? 'Dark Mode' : 'Light Mode' }}</span>
  </button>
</template>
