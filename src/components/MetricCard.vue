<script setup>
defineProps({
  label: {
    type: String,
    required: true,
  },
  value: {
    type: [String, Number],
    required: true,
  },
  description: {
    type: String,
    default: '',
  },
})
</script>

<template>
  <article
    class="rounded-[28px] border border-ink-200/70 bg-white/90 p-5 shadow-clinical transition-transform duration-200 hover:-translate-y-0.5 dark:border-white/10 dark:bg-ink-900/85 dark:shadow-clinical-dark"
  >
    <p class="text-xs font-semibold uppercase tracking-[0.24em] text-ink-500 dark:text-ink-400">
      {{ label }}
    </p>
    <div class="mt-4 flex items-end justify-between gap-4">
      <strong class="text-3xl font-semibold tracking-tight text-ink-950 dark:text-white">
        {{ value }}
      </strong>
      <span
        v-if="description"
        class="max-w-[14rem] text-right text-sm leading-5 text-ink-500 dark:text-ink-400"
      >
        {{ description }}
      </span>
    </div>
  </article>
</template>
