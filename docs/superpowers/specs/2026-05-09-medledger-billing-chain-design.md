# MEDLedger Billing Chain Design

## Overview

MEDLedger is a local fullstack application for hospital billing that combines normalized public medical data, a SQLite operational store, a local Hardhat blockchain network, and a Coinbase-like checkout flow using a custom token named `MED`.

The system is intentionally designed as a development MVP. It demonstrates these four capabilities in one coherent workflow:

1. Hospital billing records derived from public medical datasets.
2. On-chain payment settlement using a local token named `MED`.
3. Wallet management for patients and hospital actors.
4. Smart contract driven invoice registration and payment settlement.

The project will run entirely on a local machine using:

- `Vue 3 + Vite` for the frontend.
- `Fastify` for the backend API.
- `SQLite` for operational persistence.
- `Hardhat` for the local blockchain and smart contracts.

## Goals

- Build a local hospital billing application, not a generic blockchain demo.
- Normalize public medical data into a billing-oriented schema.
- Keep medical source data and billing details off-chain.
- Use blockchain only for invoice integrity anchoring and token settlement.
- Provide a local Coinbase-like checkout flow for paying invoices in `MED`.
- Keep the stack lightweight and runnable by one developer on one machine.

## Non-Goals

- Production-grade custody or key management.
- Integration with the real Coinbase API or Coinbase Commerce.
- Full electronic medical record functionality.
- Insurance adjudication, claim submission, or dispute workflows.
- Regulatory compliance implementation such as HIPAA-grade controls.
- Multi-node blockchain consensus beyond a local Hardhat network.

## Recommended Architecture

The system follows a hybrid model:

- Operational records live in `SQLite`.
- Invoice integrity is anchored on-chain via a deterministic invoice hash.
- Payment settlement is executed on-chain using `MED`.
- The backend is the orchestration layer between the UI, database, and chain.

This architecture is preferred over a mostly-on-chain design because hospital billing data changes often, requires flexible querying, and should not expose detailed financial or medical data to the blockchain layer.

## High-Level Components

### Frontend

The frontend stays in the existing Vite application and provides:

- Admin dashboard for dataset import and system overview.
- Patient and encounter browsing.
- Invoice generation and finalization UI.
- Wallet management UI.
- Coinbase-like local checkout UI for invoice payment.
- Chain explorer UI for invoice hash and transaction status.

### Backend API

The Fastify backend provides:

- Dataset import and normalization endpoints.
- CRUD and workflow endpoints for billing records.
- Wallet creation and faucet functions for local development.
- Smart contract orchestration for invoice registration and payment.
- Event syncing from Hardhat into SQLite.

### SQLite Layer

SQLite stores:

- Public medical source records after ingest.
- Normalized patient, encounter, and billing structures.
- Application wallet metadata and internal ledger history.
- Smart contract sync state and indexed blockchain events.

### Blockchain Layer

Hardhat provides:

- Local network for deterministic development.
- Deployment of the `MEDToken` contract.
- Deployment of the `HospitalBillingSettlement` contract.
- Local addresses for admin, hospital, and patient wallets.

## Public Dataset Strategy

The system should ingest public data and normalize it into a billing domain rather than requiring a fully realistic hospital EHR source.

Recommended dataset inputs:

- Kaggle Hospital Management Dataset for patient, appointment, and billing-like operational records.
- CMS or Kaggle inpatient charge data for public charge references and billing normalization support.

The importer will not attempt to preserve every column from each source. Instead it will map source data into a common billing model:

- patient
- provider
- encounter
- service item
- invoice
- invoice item

If a dataset does not include explicit invoice lines, the importer will derive billable items by combining visit categories, diagnosis or procedure categories, and a local tariff mapping table.

## Data Model

### Source and Normalization Tables

- `medical_source_records`
  - Stores imported rows from public datasets.
  - Keeps raw source payload, source file identifier, and normalization status.
- `dataset_imports`
  - Stores import job metadata, source type, row counts, and error summaries.

### Core Billing Domain Tables

- `patients`
  - Canonical patient records used by the app.
- `providers`
  - Hospital units, doctors, or service providers tied to encounters and invoices.
- `service_items`
  - Catalog of chargeable services, procedures, medications, lab tests, and admin fees.
- `encounters`
  - Patient visits or treatment episodes that become the basis for billing.
- `invoice_items`
  - Line items linked to one invoice and one service item.
- `invoices`
  - Billing header with totals, payer, payee, currency reference, `MED` amount, and lifecycle status.

### Wallet and Ledger Tables

- `wallets`
  - App-level wallet metadata, linked role, chain address, and local status.
- `wallet_transactions`
  - Internal application ledger for mint, faucet, sync, debit, credit, and payment actions.

### Chain Tracking Tables

- `chain_transactions`
  - Records outbound blockchain writes and their sync status.
- `smart_contract_events`
  - Stores indexed events from Hardhat.
- `chain_sync_state`
  - Stores the last processed block height for each event stream.

## Invoice Lifecycle

The invoice workflow is designed to demonstrate a real billing and settlement path.

### Draft

- A patient encounter exists.
- Billable items are selected or derived from normalized data.
- The backend calculates subtotal and total.

### Finalized

- The backend builds a canonical invoice payload.
- The payload is hashed deterministically into `invoice_hash`.
- The invoice is locked against arbitrary line-item mutation.
- The invoice is registered on-chain through the settlement contract.

### Checkout Pending

- A payment session is created for the finalized invoice.
- The user sees a Coinbase-like payment experience:
  - invoice reference
  - payer wallet
  - recipient wallet
  - `MED` amount
  - session expiry
  - payment status

### Paid and Settled

- The patient wallet pays the invoice in `MED`.
- The settlement contract emits the payment event.
- The backend syncs the event and marks the invoice as paid or settled.

## Invoice Hashing Rules

The invoice hash exists to prove that the billed content at payment time matches what was finalized by the system.

The canonical hash input should include:

- invoice identifier
- patient identifier
- provider identifier
- finalized timestamp
- normalized service line identifiers
- quantity and unit price per line
- total amount in `MED`

The hash should not include presentation-only fields or mutable UI metadata.

This allows the system to verify that:

- the invoice content was finalized before payment
- the invoice content was not silently altered after registration
- the on-chain record corresponds to the off-chain invoice

## Smart Contracts

### `MEDToken`

`MEDToken` is the local utility token used for all settlement.

Responsibilities:

- ERC-20 compatible token behavior.
- Initial mint to a treasury or admin wallet for local development.
- Optional faucet or controlled mint path for demos.

Constraints:

- This token is only for local development and simulation.
- Fiat exchange behavior is represented in app logic, not decentralized price discovery.

### `HospitalBillingSettlement`

This contract manages invoice registration and payment state.

Responsibilities:

- Register finalized invoices.
- Prevent duplicate invoice registration when not allowed by business rules.
- Allow payment for registered unpaid invoices.
- Prevent double payment.
- Emit events for invoice registration and payment completion.

Required stored fields per invoice:

- `invoiceId`
- `invoiceHash`
- `payer`
- `receiver`
- `amountMed`
- `status`

Expected functions:

- `registerInvoice`
- `payInvoice`
- `getInvoice`

Expected events:

- `InvoiceRegistered`
- `InvoicePaid`

## Wallet Model

The wallet design is intentionally simple and split into two layers.

### On-Chain Wallet

Each actor gets a local Hardhat address:

- admin
- hospital
- patient

These addresses perform token transfer and settlement activity.

### App Wallet

The application also keeps an app-level wallet record in SQLite:

- logical owner
- wallet role
- mapped chain address
- cached balance
- creation metadata
- sync status

This enables fast UI querying without requiring direct chain reads for every page load.

## Coinbase-Like Local Payment Flow

The checkout should feel like a local version of Coinbase Commerce, but without any external dependency.

Required payment session behavior:

- create a payment session for one finalized invoice
- display invoice reference and amount in `MED`
- display payer and receiver addresses
- show session status such as pending, confirmed, expired
- allow confirmation of payment through the local chain workflow

The backend will orchestrate the contract call and then index the resulting events back into SQLite.

## API Design

### Dataset and Normalization

- `POST /api/datasets/import`
  - Starts import and normalization for supported public dataset files.
- `GET /api/datasets/imports`
  - Lists previous import runs and status.

### Billing Data

- `GET /api/patients`
- `GET /api/encounters`
- `GET /api/invoices`
- `POST /api/invoices`
  - Creates a draft invoice from encounter data.
- `POST /api/invoices/:id/finalize`
  - Finalizes invoice, computes hash, and registers it on-chain.

### Payments

- `POST /api/payments/session`
  - Creates a payment session for one invoice.
- `POST /api/payments/:id/confirm`
  - Confirms and executes payment through the settlement contract.

### Wallets

- `GET /api/wallets`
- `POST /api/wallets`
- `POST /api/wallets/faucet`
  - Tops up a wallet with demo `MED`.

### Chain and Sync

- `GET /api/chain/transactions`
- `POST /api/chain/sync-events`

## Frontend Pages

### Dashboard

Shows:

- invoice counts by status
- total billed and paid in `MED`
- wallet summary
- chain sync summary

### Dataset Import

Allows:

- loading a supported public dataset file
- running normalization
- reviewing import counts and errors

### Patients and Encounters

Allows:

- browsing normalized patients
- viewing associated encounters
- jumping from encounter to invoice creation

### Invoice Builder

Allows:

- selecting encounter billable items
- generating a draft invoice
- reviewing item totals
- finalizing invoice

### Wallet Page

Allows:

- creating wallets
- viewing balances
- funding demo wallets
- viewing transaction history

### Checkout Page

Allows:

- viewing a payment session
- paying in `MED`
- monitoring pending and confirmed status

### Contract Explorer

Allows:

- viewing invoice hash
- viewing tx hash
- viewing registered contract events

## Local File and Folder Plan

The implementation should keep the existing frontend root and add backend and blockchain layers to the same repository.

Recommended structure:

- `src/`
- `server/`
- `contracts/`
- `scripts/`
- `data/`
- `database/`

Key files likely include:

- `server/app.js`
- `server/plugins/*`
- `server/routes/*`
- `server/services/*`
- `server/db/*`
- `contracts/MEDToken.sol`
- `contracts/HospitalBillingSettlement.sol`
- `scripts/import-dataset.*`
- `scripts/deploy-contracts.*`

## Development Workflow

The local system should be runnable in a simple sequence:

1. Start Hardhat local node.
2. Deploy smart contracts.
3. Initialize SQLite schema.
4. Import and normalize public dataset data.
5. Start Fastify backend.
6. Start Vite frontend.

The final developer workflow should later be wrapped with convenient package scripts where possible.

## Security and Privacy Boundaries

This MVP uses conservative boundaries for a local demo:

- Detailed medical data remains in SQLite only.
- Blockchain stores minimal billing metadata and a deterministic hash.
- Local private keys may be managed by the backend for demo convenience.
- `MED` conversion rate is fixed in app logic.

The design explicitly avoids claiming production-readiness for:

- private key custody
- regulated medical data compliance
- external payment compliance
- adversarial smart contract governance

## Error Handling

The system must make these failure cases explicit:

- dataset import parse failure
- normalization rejection for invalid source rows
- wallet not found
- insufficient `MED` balance
- invoice already paid
- invoice finalization attempted twice
- chain transaction submission failure
- event sync lag or mismatch

The UI should present these as workflow-specific errors rather than generic crashes.

## Testing Strategy

The MVP should include end-to-end confidence around the billing lifecycle.

Required test coverage areas:

- dataset import and normalization
- invoice total generation
- deterministic invoice hash generation
- contract deployment and registration flow
- successful invoice payment
- prevention of double payment
- wallet funding and balance updates
- event sync from Hardhat into SQLite

## Acceptance Criteria

The MVP is complete when all of the following are true:

- A public medical dataset can be imported into the app.
- The imported data is normalized into billing-oriented tables.
- A user can create and finalize an invoice from normalized records.
- Finalizing an invoice writes its canonical hash to the chain.
- A patient wallet can receive demo `MED`.
- A finalized invoice can be paid through a local Coinbase-like checkout flow.
- The payment is reflected both on-chain and in SQLite.
- The frontend exposes billing, wallet, payment, and contract status views.

## Rationale for Scope

This design intentionally keeps the project focused on one coherent use case: hospital billing settlement. That is the narrowest scope that still satisfies all requested capabilities:

- blockchain
- public medical dataset usage
- payment using a `MED` coin
- wallet support
- smart contract support
- SQLite persistence

Keeping the scope narrow avoids building a fake general hospital system while still producing a meaningful end-to-end blockchain billing demo.
