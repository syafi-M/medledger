# MEDLedger

MEDLedger adalah aplikasi fullstack lokal untuk simulasi billing rumah sakit berbasis blockchain. Proyek ini menggabungkan dataset medis publik, penyimpanan operasional di SQLite, smart contract pada jaringan Hardhat lokal, wallet untuk aktor sistem, dan alur checkout pembayaran bergaya Coinbase menggunakan token `MED`.

## Tujuan Proyek

Proyek ini dibuat untuk memenuhi kebutuhan berikut:

- `A.` blockchain untuk rumah sakit dengan data medis publik
- `B.` mekanisme payment berbasis alur mirip Coinbase dengan koin `MED`
- `C.` wallet untuk transaksi
- `D.` smart contract untuk registrasi dan settlement invoice
- database utama menggunakan `SQLite`

## Status Requirement

- `A. Blockchain rumah sakit + dataset publik`: terpenuhi
  Dataset publik CMS Hospital Price Transparency diimpor dan dinormalisasi menjadi patient, encounter, service item, dan invoice billing rumah sakit.
- `B. Payment berbasis Coinbase dengan MED`: terpenuhi dalam bentuk lokal/simulatif
  Sistem memiliki checkout session, nominal `MED`, status `pending/confirmed`, dan settlement payment flow yang meniru pola Coinbase Commerce.
- `C. Wallet transaksi`: terpenuhi
  Tersedia wallet untuk admin, rumah sakit, dan pasien, lengkap dengan saldo, faucet, dan riwayat transaksi.
- `D. Smart contract`: terpenuhi
  Tersedia contract token `MED` dan contract settlement invoice.
- `SQLite`: terpenuhi
  Persistensi utama ada di `database/medledger.sqlite`.

## Arsitektur Singkat

- `Frontend`
  `Vue 3 + Vite` untuk dashboard admin, invoice pipeline, wallet, checkout, dan chain activity.
- `Backend`
  `Fastify` untuk API import dataset, billing workflow, wallet orchestration, payment session, dan event sync.
- `Database`
  `SQLite` via `better-sqlite3` untuk patient, provider, encounter, invoice, wallet, payment session, dan chain log.
- `Blockchain`
  `Hardhat` lokal untuk smart contract `MEDToken` dan `HospitalBillingSettlement`.

## Stack

- `Vue 3 + Vite`
- `TailwindCSS`
- `Fastify`
- `SQLite` via `better-sqlite3`
- `Hardhat`
- `ethers`

## Dataset Publik

Sumber dataset yang dipakai:

- `https://raw.githubusercontent.com/CMSgov/hospital-price-transparency/master/examples/CSV/Wide%20Format%20Examples/V3.0.0_Wide_CSV_Format_Example.csv`

Dataset ini dinormalisasi menjadi:

- `providers`
- `service_items`
- `patients`
- `encounters`
- `invoices`
- `invoice_items`
- `wallet mappings`

Catatan:

- Dataset yang dipakai adalah data publik medis/billing yang diperoleh dari sumber terbuka, bukan dataset Kaggle.
- Ini tetap sesuai dengan requirement awal karena Anda memberi opsi memakai data medis publik lain yang dapat diperoleh.

## Smart Contract

### `MEDToken.sol`

Contract token lokal bergaya ERC-20 untuk:

- mint token `MED`
- transfer antar wallet
- approval untuk contract settlement

### `HospitalBillingSettlement.sol`

Contract settlement invoice untuk:

- registrasi invoice final ke blockchain
- penyimpanan `invoiceHash`
- validasi status invoice
- pencegahan double payment
- payment settlement dari wallet pasien ke wallet rumah sakit

## Struktur Repo

- `src/`
  frontend dashboard
- `server/`
  backend Fastify, service billing, wallet, chain sync, SQLite access
- `contracts/`
  smart contract Solidity
- `scripts/`
  init database, import dataset, deploy contract
- `database/`
  file SQLite
- `data/`
  dataset mentah dan metadata contract deployment
- `docs/`
  spesifikasi desain

## Script Utama

- `npm run dev`
- `npm run dev:client`
- `npm run dev:server`
- `npm run build`
- `npm run db:init`
- `npm run data:import`
- `npm run contracts:compile`
- `npm run chain`
- `npm run chain:deploy`

## Cara Menjalankan

1. Install dependency:

```bash
npm install
```

2. Compile smart contract:

```bash
npm run contracts:compile
```

3. Inisialisasi SQLite:

```bash
npm run db:init
```

4. Import dataset publik:

```bash
npm run data:import
```

5. Jalankan Hardhat node:

```bash
npm run chain
```

6. Di terminal lain, deploy contract:

```bash
npm run chain:deploy
```

7. Di terminal lain, jalankan frontend dan backend:

```bash
npm run dev
```

## URL Lokal

- Frontend: `http://127.0.0.1:5173`
- Backend: `http://127.0.0.1:3001`

## Alur Demo End-to-End

1. Import dataset publik dari dashboard.
2. Tinjau patient, encounter, invoice, dan wallet hasil normalisasi.
3. Finalize invoice draft untuk menulis hash invoice ke blockchain.
4. Fund wallet pasien dengan token `MED`.
5. Buat checkout session.
6. Confirm payment untuk settlement invoice di chain lokal.
7. Sync contract events kembali ke SQLite.

## Komponen Fungsional Utama

- `Dashboard`
  ringkasan invoice, jumlah wallet, total MED billed, total MED settled
- `Billing Pipeline`
  daftar invoice draft/finalized/paid
- `Coinbase-Like Checkout`
  payment session lokal dengan status payment
- `Wallet Management`
  treasury, hospital wallet, patient wallet, faucet, saldo
- `Chain Activity`
  log transaksi chain dan hasil sinkronisasi event

## Batasan Implementasi Saat Ini

- Integrasi Coinbase di proyek ini adalah `Coinbase-like local flow`, bukan Coinbase API asli.
- Token `MED` berjalan di jaringan `Hardhat localhost`, bukan blockchain publik produksi.
- Private key wallet diperlakukan sebagai wallet demo development, bukan custody production.
- Data medis detail tidak disimpan on-chain; hanya metadata invoice minimal dan `invoiceHash`.
- Sistem ini adalah `MVP/demo lokal`, bukan platform billing rumah sakit production-ready.

## Catatan Teknis

- Persistensi utama: `database/medledger.sqlite`
- Metadata deployment contract: `data/contracts/localhost.json`
- Hardhat 2 memberi warning pada Node `v25`; proyek masih bisa jalan pada pengujian lokal, tetapi Node `18`, `20`, atau `22` lebih aman.

## Ringkasan

Untuk requirement awal, MEDLedger saat ini sudah cukup sebagai MVP lokal:

- ada blockchain
- ada dataset medis publik
- ada payment flow ala Coinbase dengan `MED`
- ada wallet
- ada smart contract
- ada SQLite

Jika dibutuhkan tahap lanjutan, pengembangan berikutnya yang paling logis adalah:

- integrasi Coinbase asli via sandbox
- ekspor laporan billing
- role-based access
- audit trail yang lebih lengkap
- hardening keamanan dan deployment non-lokal
