<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import MetricCard from './components/MetricCard.vue'
import PanelShell from './components/PanelShell.vue'
import SectionHeader from './components/SectionHeader.vue'
import StatusBadge from './components/StatusBadge.vue'
import ThemeToggle from './components/ThemeToggle.vue'

const dashboard = ref(null)
const patients = ref([])
const encounters = ref([])
const invoices = ref([])
const wallets = ref([])
const paymentSessions = ref([])
const chainTransactions = ref([])
const loading = ref(false)
const actionMessage = ref('Initialize the public dataset import to generate billing records from CMS hospital pricing data.')
const faucetAmount = ref(25)
const themeMode = ref('light')

const apiBase = 'http://127.0.0.1:3001/api'
const themeStorageKey = 'medledger_theme_mode'

const kpis = computed(() => {
  if (!dashboard.value) {
    return []
  }

  return [
    {
      label: 'Invoices',
      value: dashboard.value.invoiceCount,
      description: 'Normalized from the CMS public pricing dataset.',
    },
    {
      label: 'Wallets',
      value: dashboard.value.walletCount,
      description: 'Treasury, hospital, and patient addresses mapped locally.',
    },
    {
      label: 'MED Billed',
      value: dashboard.value.totalMed,
      description: 'Token-denominated billing volume across all invoice drafts and finals.',
    },
    {
      label: 'MED Settled',
      value: dashboard.value.paidMed,
      description: 'Amount already settled through the local Hardhat payment rail.',
    },
  ]
})

const pendingInvoices = computed(() =>
  invoices.value.filter((invoice) => invoice.status === 'draft' || invoice.status === 'finalized')
)

const finalizedInvoices = computed(() =>
  invoices.value.filter((invoice) => invoice.status === 'finalized')
)

const settledInvoices = computed(() =>
  invoices.value.filter((invoice) => invoice.status === 'paid')
)

const pendingSessions = computed(() =>
  paymentSessions.value.filter((session) => session.status === 'pending')
)

const walletBalanceById = computed(() =>
  Object.fromEntries(
    wallets.value.map((wallet) => [Number(wallet.id), Number(wallet.cached_balance_med || 0)])
  )
)

function getSessionBalance(session) {
  const directBalance = Number(session.payer_balance_med)
  if (Number.isFinite(directBalance)) {
    return directBalance
  }

  return Number(walletBalanceById.value[Number(session.payer_wallet_id)] || 0)
}

function canSettleSession(session) {
  return getSessionBalance(session) >= Number(session.amount_med || 0)
}

function getSessionShortfall(session) {
  return Math.max(0, Number(session.amount_med || 0) - getSessionBalance(session))
}

const clinicalNarrative = computed(() => {
  const importDate = dashboard.value?.lastImport?.created_at
  if (!importDate) {
    return 'No dataset is loaded yet. Import the CMS source first to create clinical billing records.'
  }

  return `Last public dataset import completed on ${importDate}. The current workspace is optimized for a supervised hospital billing demonstration.`
})

async function apiFetch(path, options = {}) {
  const headers = {
    ...(options.headers || {}),
  }

  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${apiBase}${path}`, {
    headers,
    ...options,
  })

  const payload = await response.json()
  if (!response.ok) {
    throw new Error(payload.error || 'Request failed')
  }

  return payload
}

async function refreshAll() {
  loading.value = true
  try {
    const [
      dashboardPayload,
      patientsPayload,
      encountersPayload,
      invoicesPayload,
      walletsPayload,
      sessionsPayload,
      chainPayload,
    ] = await Promise.all([
      apiFetch('/dashboard'),
      apiFetch('/patients'),
      apiFetch('/encounters'),
      apiFetch('/invoices'),
      apiFetch('/wallets'),
      apiFetch('/payment-sessions'),
      apiFetch('/chain/transactions'),
    ])

    dashboard.value = dashboardPayload
    patients.value = patientsPayload
    encounters.value = encountersPayload
    invoices.value = invoicesPayload
    wallets.value = walletsPayload
    paymentSessions.value = sessionsPayload
    chainTransactions.value = chainPayload
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function runImport() {
  loading.value = true
  actionMessage.value = 'Downloading and normalizing the public CMS dataset...'
  try {
    const result = await apiFetch('/datasets/import', { method: 'POST' })
    actionMessage.value = `Imported ${result.normalizedRows} billable services from the CMS public dataset.`
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function finalizeInvoice(invoiceId) {
  loading.value = true
  actionMessage.value = `Registering invoice ${invoiceId} on the local Hardhat chain...`
  try {
    await apiFetch(`/invoices/${invoiceId}/finalize`, { method: 'POST' })
    actionMessage.value = 'Invoice finalized and anchored on-chain.'
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function createPaymentSession(invoiceId) {
  loading.value = true
  actionMessage.value = `Creating a MED checkout session for invoice ${invoiceId}...`
  try {
    await apiFetch('/payments/session', {
      method: 'POST',
      body: JSON.stringify({ invoiceId }),
    })
    actionMessage.value = 'Payment session created.'
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function confirmPayment(sessionId) {
  loading.value = true
  actionMessage.value = `Executing on-chain MED settlement for session ${sessionId}...`
  try {
    await apiFetch(`/payments/${sessionId}/confirm`, { method: 'POST' })
    actionMessage.value = 'Payment confirmed and invoice settled.'
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function fundWallet(walletId, amountOverride = null) {
  const amountMed = Number(amountOverride ?? faucetAmount.value)
  loading.value = true
  actionMessage.value = `Funding wallet ${walletId} with ${amountMed} demo MED...`
  try {
    await apiFetch('/wallets/faucet', {
      method: 'POST',
      body: JSON.stringify({
        walletId,
        amountMed,
      }),
    })
    actionMessage.value = 'Wallet funded from the MED treasury faucet.'
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

async function syncEvents() {
  loading.value = true
  actionMessage.value = 'Syncing contract events from Hardhat into SQLite...'
  try {
    const result = await apiFetch('/chain/sync-events', { method: 'POST' })
    actionMessage.value = `Synced ${result.syncedEvents.length} contract events.`
    await refreshAll()
  } catch (error) {
    actionMessage.value = error.message
  } finally {
    loading.value = false
  }
}

function applyTheme(mode) {
  const root = document.documentElement
  root.classList.toggle('dark', mode === 'dark')
}

function toggleTheme() {
  themeMode.value = themeMode.value === 'dark' ? 'light' : 'dark'
}

function initializeTheme() {
  const stored = window.localStorage.getItem(themeStorageKey)
  if (stored === 'light' || stored === 'dark') {
    themeMode.value = stored
  } else {
    themeMode.value = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }

  applyTheme(themeMode.value)
}

watch(themeMode, (mode) => {
  window.localStorage.setItem(themeStorageKey, mode)
  applyTheme(mode)
})

onMounted(() => {
  initializeTheme()
  refreshAll()
})
</script>

<template>
  <main class="relative overflow-hidden">
    <div
      class="pointer-events-none absolute inset-0 bg-clinical-grid bg-[size:48px_48px] opacity-40 dark:opacity-10"
    />

    <div class="relative mx-auto flex min-h-screen w-full max-w-[1480px] flex-col px-4 py-4 sm:px-6 lg:px-8">
      <PanelShell>
        <div class="flex flex-col gap-8">
          <div class="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
            <div class="max-w-4xl">
              <div class="mb-4 flex flex-wrap items-center gap-3">
                <span
                  class="inline-flex items-center rounded-full border border-clinical-200 bg-clinical-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.26em] text-clinical-700 dark:border-clinical-400/30 dark:bg-clinical-400/10 dark:text-clinical-200"
                >
                  MEDLedger
                </span>
                <StatusBadge
                  :status="dashboard?.chainConfigured ? 'Hardhat Ready' : 'Deploy Contracts First'"
                  :active="dashboard?.chainConfigured"
                />
              </div>

              <h1
                class="max-w-5xl text-4xl font-semibold tracking-tight text-ink-950 dark:text-white sm:text-5xl lg:text-6xl"
              >
                Clinical billing operations with a local MED settlement rail.
              </h1>
              <p
                class="mt-5 max-w-3xl text-base leading-7 text-ink-600 dark:text-ink-300 sm:text-lg"
              >
                Public CMS pricing data is normalized into a hospital billing workspace. Finalized
                invoices are hashed on-chain, patient wallets are funded in MED, and settlement
                flows back into SQLite for auditability.
              </p>
            </div>

            <div class="flex flex-col gap-3 xl:min-w-[280px] xl:items-end">
              <ThemeToggle :mode="themeMode" @toggle="toggleTheme" />
              <div class="grid w-full gap-3 sm:grid-cols-2 xl:w-[320px] xl:grid-cols-1">
                <button
                  type="button"
                  class="inline-flex items-center justify-center rounded-full bg-clinical-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-clinical-600/20 transition hover:bg-clinical-700 disabled:opacity-50"
                  :disabled="loading"
                  @click="runImport"
                >
                  Import Public Dataset
                </button>
                <button
                  type="button"
                  class="inline-flex items-center justify-center rounded-full border border-ink-200 bg-white px-5 py-3 text-sm font-semibold text-ink-700 transition hover:border-clinical-300 hover:text-clinical-700 dark:border-white/10 dark:bg-ink-900 dark:text-ink-100 dark:hover:border-clinical-300/40 dark:hover:text-clinical-200"
                  :disabled="loading"
                  @click="syncEvents"
                >
                  Sync Chain Events
                </button>
              </div>
            </div>
          </div>

          <div
            class="grid gap-4 rounded-[28px] border border-ink-200/70 bg-ink-50/80 p-5 dark:border-white/10 dark:bg-ink-950/60 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
          >
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.28em] text-ink-500 dark:text-ink-400">
                Clinical Status
              </p>
              <p class="mt-3 text-sm leading-7 text-ink-600 dark:text-ink-300">
                {{ actionMessage }}
              </p>
            </div>
            <div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <div class="rounded-3xl border border-white/70 bg-white/80 p-4 dark:border-white/10 dark:bg-white/5">
                <p class="text-xs uppercase tracking-[0.2em] text-ink-500 dark:text-ink-400">Pending Invoices</p>
                <strong class="mt-2 block text-2xl font-semibold text-ink-950 dark:text-white">
                  {{ pendingInvoices.length }}
                </strong>
              </div>
              <div class="rounded-3xl border border-white/70 bg-white/80 p-4 dark:border-white/10 dark:bg-white/5">
                <p class="text-xs uppercase tracking-[0.2em] text-ink-500 dark:text-ink-400">Active Checkout</p>
                <strong class="mt-2 block text-2xl font-semibold text-ink-950 dark:text-white">
                  {{ pendingSessions.length }}
                </strong>
              </div>
              <div class="rounded-3xl border border-white/70 bg-white/80 p-4 dark:border-white/10 dark:bg-white/5">
                <p class="text-xs uppercase tracking-[0.2em] text-ink-500 dark:text-ink-400">Settled Invoices</p>
                <strong class="mt-2 block text-2xl font-semibold text-ink-950 dark:text-white">
                  {{ settledInvoices.length }}
                </strong>
              </div>
            </div>
          </div>
        </div>
      </PanelShell>

      <section class="mt-6 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          v-for="kpi in kpis"
          :key="kpi.label"
          :label="kpi.label"
          :value="kpi.value"
          :description="kpi.description"
        />
      </section>

      <section class="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.95fr)]">
        <PanelShell>
          <SectionHeader
            eyebrow="Operations"
            title="Billing Pipeline"
            :meta="`1 MED = ${dashboard?.medUsdRate ?? 10} USD`"
          />

          <div class="grid gap-4">
            <article
              v-for="invoice in invoices"
              :key="invoice.id"
              class="rounded-[26px] border border-ink-200/80 bg-ink-50/85 p-5 dark:border-white/10 dark:bg-ink-950/60"
            >
              <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <div class="flex flex-wrap items-center gap-3">
                    <strong class="text-lg font-semibold text-ink-950 dark:text-white">
                      {{ invoice.invoice_code }}
                    </strong>
                    <StatusBadge :status="invoice.status" />
                  </div>
                  <p class="mt-2 text-sm text-ink-600 dark:text-ink-300">
                    {{ invoice.patient_name }} · {{ invoice.provider_name }}
                  </p>
                  <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                    {{ invoice.total_usd }} USD · {{ invoice.total_med }} MED
                  </p>
                </div>

                <div class="flex flex-wrap gap-2">
                  <button
                    v-if="invoice.status === 'draft'"
                    type="button"
                    class="inline-flex items-center rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 transition hover:border-clinical-300 hover:text-clinical-700 dark:border-white/10 dark:bg-ink-900 dark:text-ink-100 dark:hover:border-clinical-300/40"
                    :disabled="loading"
                    @click="finalizeInvoice(invoice.id)"
                  >
                    Finalize On-Chain
                  </button>
                  <button
                    v-if="invoice.status === 'finalized'"
                    type="button"
                    class="inline-flex items-center rounded-full bg-clinical-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-clinical-700"
                    :disabled="loading"
                    @click="createPaymentSession(invoice.id)"
                  >
                    Create Checkout
                  </button>
                </div>
              </div>

              <ul class="mt-4 grid gap-2">
                <li
                  v-for="item in invoice.items"
                  :key="item.id"
                  class="flex items-center justify-between rounded-2xl border border-white/60 bg-white/80 px-4 py-3 text-sm dark:border-white/5 dark:bg-white/[0.03]"
                >
                  <span class="pr-4 text-ink-700 dark:text-ink-200">
                    {{ item.description }}
                  </span>
                  <span class="whitespace-nowrap text-ink-500 dark:text-ink-400">
                    × {{ item.quantity }}
                  </span>
                </li>
              </ul>

              <p
                v-if="invoice.invoice_hash"
                class="mt-4 font-mono text-xs text-ink-500 dark:text-ink-400"
              >
                Hash {{ invoice.invoice_hash.slice(0, 24) }}...
              </p>
            </article>
          </div>
        </PanelShell>

        <div class="grid gap-6">
          <PanelShell>
            <SectionHeader
              eyebrow="Checkout"
              title="Coinbase-Like MED Sessions"
              :meta="`${pendingSessions.length} pending`"
            />

            <div class="grid gap-4">
            <article
              v-for="session in paymentSessions"
              :key="session.id"
                class="rounded-[26px] border border-ink-200/80 bg-ink-50/85 p-5 dark:border-white/10 dark:bg-ink-950/60"
              >
                <div class="flex items-start justify-between gap-3">
                  <strong class="text-base font-semibold text-ink-950 dark:text-white">
                    {{ session.session_code }}
                  </strong>
                  <StatusBadge :status="session.status" />
                </div>
                <p class="mt-3 text-sm text-ink-700 dark:text-ink-200">
                  {{ session.invoice_code }} · {{ session.amount_med }} MED
                </p>
                <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                  {{ session.payer_name }} → {{ session.receiver_name }}
                </p>
                <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                  Payer balance {{ getSessionBalance(session) }} MED
                </p>
                <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                  Expires {{ session.expires_at }}
                </p>
                <div v-if="session.status === 'pending'" class="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="inline-flex items-center rounded-full bg-clinical-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-clinical-700"
                    :disabled="loading || !canSettleSession(session)"
                    @click="confirmPayment(session.id)"
                  >
                    Confirm On-Chain Payment
                  </button>
                  <button
                    v-if="!canSettleSession(session)"
                    type="button"
                    class="inline-flex items-center rounded-full border border-alert-200 bg-alert-50 px-4 py-2 text-sm font-semibold text-alert-700 transition hover:border-alert-300 hover:bg-alert-100 dark:border-alert-400/30 dark:bg-alert-400/10 dark:text-alert-200"
                    :disabled="loading"
                    @click="fundWallet(session.payer_wallet_id, getSessionShortfall(session))"
                  >
                    Fund Missing {{ getSessionShortfall(session) }} MED
                  </button>
                </div>
                <p
                  v-if="session.status === 'pending' && !canSettleSession(session)"
                  class="mt-3 text-sm text-alert-700 dark:text-alert-200"
                >
                  Insufficient MED balance for this payment session.
                </p>
              </article>
            </div>
          </PanelShell>

          <PanelShell>
            <SectionHeader eyebrow="Readiness" title="Clinical Notes" />
            <div class="space-y-4">
              <div class="rounded-[26px] border border-ink-200/80 bg-ink-50/85 p-5 dark:border-white/10 dark:bg-ink-950/60">
                <p class="text-sm leading-7 text-ink-600 dark:text-ink-300">
                  {{ clinicalNarrative }}
                </p>
              </div>
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="rounded-[26px] border border-ink-200/80 bg-white/80 p-5 dark:border-white/10 dark:bg-white/[0.03]">
                  <p class="text-xs uppercase tracking-[0.2em] text-ink-500 dark:text-ink-400">Finalized</p>
                  <strong class="mt-2 block text-2xl font-semibold text-ink-950 dark:text-white">
                    {{ finalizedInvoices.length }}
                  </strong>
                </div>
                <div class="rounded-[26px] border border-ink-200/80 bg-white/80 p-5 dark:border-white/10 dark:bg-white/[0.03]">
                  <p class="text-xs uppercase tracking-[0.2em] text-ink-500 dark:text-ink-400">Import Source</p>
                  <strong class="mt-2 block text-base font-semibold text-ink-950 dark:text-white">
                    CMS HPT Example
                  </strong>
                </div>
              </div>
            </div>
          </PanelShell>
        </div>
      </section>

      <section class="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <PanelShell>
          <SectionHeader eyebrow="Wallets" title="MED Treasury and Patient Wallets">
            <template #meta>
              <label class="inline-flex items-center gap-3 text-sm text-ink-500 dark:text-ink-400">
                <span>Faucet</span>
                <input
                  v-model="faucetAmount"
                  type="number"
                  min="1"
                  step="1"
                  class="w-20 rounded-full border border-ink-200 bg-white px-3 py-2 text-right text-ink-800 outline-none transition focus:border-clinical-400 dark:border-white/10 dark:bg-ink-900 dark:text-ink-100"
                />
              </label>
            </template>
          </SectionHeader>

          <div class="grid gap-4 md:grid-cols-2">
            <article
              v-for="wallet in wallets"
              :key="wallet.id"
              class="rounded-[26px] border border-ink-200/80 bg-ink-50/85 p-5 dark:border-white/10 dark:bg-ink-950/60"
            >
              <div class="flex items-start justify-between gap-3">
                <div>
                  <strong class="text-base font-semibold text-ink-950 dark:text-white">
                    {{ wallet.wallet_code }}
                  </strong>
                  <p class="mt-1 text-sm text-ink-600 dark:text-ink-300">{{ wallet.owner_name }}</p>
                </div>
                <StatusBadge :status="wallet.role" />
              </div>
              <p class="mt-3 break-all font-mono text-xs text-ink-500 dark:text-ink-400">
                {{ wallet.chain_address }}
              </p>
              <div class="mt-5 grid grid-cols-3 gap-3">
                <div class="rounded-2xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                  <p class="text-[11px] uppercase tracking-[0.18em] text-ink-500 dark:text-ink-400">
                    Incoming
                  </p>
                  <strong class="mt-2 block text-base font-semibold text-clinical-700 dark:text-clinical-200">
                    {{ wallet.incoming_med ?? 0 }} MED
                  </strong>
                </div>
                <div class="rounded-2xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                  <p class="text-[11px] uppercase tracking-[0.18em] text-ink-500 dark:text-ink-400">
                    Outgoing
                  </p>
                  <strong class="mt-2 block text-base font-semibold text-alert-700 dark:text-alert-200">
                    {{ wallet.outgoing_med ?? 0 }} MED
                  </strong>
                </div>
                <div class="rounded-2xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                  <p class="text-[11px] uppercase tracking-[0.18em] text-ink-500 dark:text-ink-400">
                    Balance
                  </p>
                  <strong class="mt-2 block text-base font-semibold text-ink-950 dark:text-white">
                    {{ wallet.cached_balance_med }} MED
                  </strong>
                </div>
              </div>
              <button
                type="button"
                class="mt-4 inline-flex items-center rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 transition hover:border-clinical-300 hover:text-clinical-700 dark:border-white/10 dark:bg-ink-900 dark:text-ink-100 dark:hover:border-clinical-300/40"
                :disabled="loading"
                @click="fundWallet(wallet.id)"
              >
                Fund Wallet
              </button>
            </article>
          </div>
        </PanelShell>

        <PanelShell>
          <SectionHeader eyebrow="Chain Activity" title="Settlement Transactions" :meta="`${chainTransactions.length} tx tracked`" />

          <div class="grid gap-4">
            <article
              v-for="tx in chainTransactions"
              :key="tx.id"
              class="rounded-[26px] border border-ink-200/80 bg-ink-50/85 p-5 dark:border-white/10 dark:bg-ink-950/60"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <strong class="text-base font-semibold text-ink-950 dark:text-white">
                    {{ tx.tx_type }}
                  </strong>
                  <p class="mt-2 break-all font-mono text-xs text-ink-500 dark:text-ink-400">
                    {{ tx.tx_hash }}
                  </p>
                </div>
                <StatusBadge :status="tx.status" />
              </div>
              <p class="mt-3 text-sm text-ink-500 dark:text-ink-400">
                Block {{ tx.block_number ?? 'pending' }}
              </p>
            </article>
          </div>
        </PanelShell>
      </section>

      <section class="mt-6 grid gap-6 xl:grid-cols-2">
        <PanelShell>
          <SectionHeader eyebrow="Patients" title="Normalized Billing Subjects" :meta="`${patients.length} records`" />

          <div class="grid gap-3">
            <article
              v-for="patient in patients"
              :key="patient.id"
              class="grid gap-3 rounded-[24px] border border-ink-200/80 bg-ink-50/85 p-4 dark:border-white/10 dark:bg-ink-950/60 sm:grid-cols-[minmax(0,1fr)_auto]"
            >
              <div>
                <strong class="text-base font-semibold text-ink-950 dark:text-white">
                  {{ patient.full_name }}
                </strong>
                <p class="mt-1 text-sm text-ink-600 dark:text-ink-300">
                  {{ patient.patient_code }} · {{ patient.insurance_plan }}
                </p>
              </div>
              <div class="sm:text-right">
                <strong class="text-base font-semibold text-ink-950 dark:text-white">
                  {{ patient.cached_balance_med ?? 0 }} MED
                </strong>
                <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                  {{ patient.risk_tier }} risk
                </p>
              </div>
            </article>
          </div>
        </PanelShell>

        <PanelShell>
          <SectionHeader eyebrow="Encounters" title="Public Data to Billable Visits" :meta="`${encounters.length} encounters`" />

          <div class="grid gap-3">
            <article
              v-for="encounter in encounters"
              :key="encounter.id"
              class="grid gap-3 rounded-[24px] border border-ink-200/80 bg-ink-50/85 p-4 dark:border-white/10 dark:bg-ink-950/60 sm:grid-cols-[minmax(0,1fr)_auto]"
            >
              <div>
                <strong class="text-base font-semibold text-ink-950 dark:text-white">
                  {{ encounter.encounter_code }}
                </strong>
                <p class="mt-1 text-sm text-ink-600 dark:text-ink-300">
                  {{ encounter.patient_name }} · {{ encounter.encounter_type }}
                </p>
              </div>
              <div class="sm:max-w-[20rem] sm:text-right">
                <strong class="text-sm font-semibold capitalize text-ink-800 dark:text-ink-200">
                  {{ encounter.status }}
                </strong>
                <p class="mt-1 text-sm text-ink-500 dark:text-ink-400">
                  {{ encounter.service_summary }}
                </p>
              </div>
            </article>
          </div>
        </PanelShell>
      </section>

      <footer
        class="mt-6 rounded-[32px] border border-ink-200/70 bg-white/80 p-6 text-sm leading-7 text-ink-600 shadow-clinical dark:border-white/10 dark:bg-ink-900/80 dark:text-ink-300 dark:shadow-clinical-dark"
      >
        <p>
          Workflow: import CMS public pricing data, review seeded encounters, finalize invoices,
          create MED checkout sessions, fund patient wallets, confirm on-chain settlement, then
          sync contract events back into SQLite.
        </p>
        <p class="mt-2">
          If chain actions fail, run <code class="rounded bg-clinical-50 px-1.5 py-0.5 font-mono text-clinical-700 dark:bg-clinical-400/10 dark:text-clinical-200">npm run chain</code>
          and <code class="rounded bg-clinical-50 px-1.5 py-0.5 font-mono text-clinical-700 dark:bg-clinical-400/10 dark:text-clinical-200">npm run chain:deploy</code>
          before returning to the dashboard.
        </p>
      </footer>
    </div>
  </main>
</template>
