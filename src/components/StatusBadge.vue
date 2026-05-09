<script setup>
import { computed } from 'vue'

const props = defineProps({
  status: {
    type: String,
    required: true,
  },
  active: {
    type: Boolean,
    default: false,
  },
})

const classes = computed(() => {
  const status = String(props.status).toLowerCase()

  if (props.active || ['paid', 'confirmed', 'hospital', 'admin', 'credit'].includes(status)) {
    return 'border border-clinical-200 bg-clinical-50 text-clinical-700 dark:border-clinical-400/30 dark:bg-clinical-400/10 dark:text-clinical-200'
  }

  if (['draft', 'pending'].includes(status)) {
    return 'border border-alert-200 bg-alert-50 text-alert-700 dark:border-alert-400/30 dark:bg-alert-400/10 dark:text-alert-200'
  }

  if (['finalized'].includes(status)) {
    return 'border border-ink-200 bg-ink-100 text-ink-700 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-200'
  }

  return 'border border-ink-200 bg-white text-ink-600 dark:border-white/10 dark:bg-ink-800 dark:text-ink-300'
})
</script>

<template>
  <span
    :class="classes"
    class="inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em]"
  >
    {{ status }}
  </span>
</template>
