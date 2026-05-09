import Fastify from "fastify";
import cors from "@fastify/cors";
import {
  confirmPaymentSession,
  createDraftInvoice,
  createPaymentSession,
  createWallet,
  faucetWallet,
  finalizeInvoice,
  getDashboard,
  listChainTransactions,
  listEncounters,
  listInvoices,
  listPaymentSessions,
  listPatients,
  listWallets,
  runDatasetImport,
  setupSystem,
  syncContractEvents,
} from "./lib/service.js";

const app = Fastify({ logger: true });

await setupSystem();
await app.register(cors, { origin: true });

app.get("/api/health", async () => ({
  ok: true,
  timestamp: new Date().toISOString(),
}));

app.get("/api/dashboard", async () => getDashboard());
app.get("/api/patients", async () => listPatients());
app.get("/api/encounters", async () => listEncounters());
app.get("/api/invoices", async () => listInvoices());
app.get("/api/wallets", async () => listWallets());
app.get("/api/payment-sessions", async () => listPaymentSessions());
app.get("/api/chain/transactions", async () => listChainTransactions());

app.post("/api/datasets/import", async (_request, reply) => {
  try {
    return await runDatasetImport();
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/invoices", async (request, reply) => {
  try {
    return createDraftInvoice(request.body.encounterId);
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/invoices/:id/finalize", async (request, reply) => {
  try {
    return await finalizeInvoice(Number(request.params.id));
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/payments/session", async (request, reply) => {
  try {
    return createPaymentSession(request.body.invoiceId);
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/payments/:id/confirm", async (request, reply) => {
  try {
    return await confirmPaymentSession(Number(request.params.id));
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/wallets", async (request, reply) => {
  try {
    return createWallet(request.body);
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/wallets/faucet", async (request, reply) => {
  try {
    return await faucetWallet(Number(request.body.walletId), Number(request.body.amountMed));
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

app.post("/api/chain/sync-events", async (request, reply) => {
  try {
    return await syncContractEvents();
  } catch (error) {
    reply.code(400);
    return { error: error.message };
  }
});

const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 3001);

app.listen({ host, port }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
