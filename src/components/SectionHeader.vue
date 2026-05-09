<script setup>
defineProps({
  eyebrow: {
    type: String,
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  meta: {
    type: String,
    default: '',
  },
})
</script>

<template>
  <div class="mb-5 flex flex-wrap items-start justify-between gap-4">
    <div>
      <p
        class="text-[11px] font-semibold uppercase tracking-[0.28em] text-clinical-600 dark:text-clinical-300"
      >
        {{ eyebrow }}
      </p>
      <h2 class="mt-2 text-xl font-semibold tracking-tight text-ink-950 dark:text-white">
        {{ title }}
      </h2>
    </div>
    <div v-if="$slots.meta || meta" class="text-sm text-ink-500 dark:text-ink-400">
      <slot name="meta">
        {{ meta }}
      </slot>
    </div>
  </div>
</template>
