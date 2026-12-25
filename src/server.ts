import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";
import { criarApp } from "./rotas.ts";

// O Vercel só reconhece como entrada um ficheiro que importe "fastify".
const app: FastifyInstance = criarApp(true);

/** Entrada no Vercel: recebe cada pedido directamente, sem abrir porta. */
export default async function tratar(pedido: IncomingMessage, resposta: ServerResponse) {
  await app.ready();
  app.server.emit("request", pedido, resposta);
}

// Esperar por `listen` ao carregar o módulo deixava a função do Vercel sem responder.
if (!process.env.VERCEL) {
  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || "127.0.0.1";
  await app.listen({ port, host });
  console.log(`API Aduaneiro em http://${host}:${port}/v1/saude`);
  for (const sinal of ["SIGINT", "SIGTERM"] as const) process.once(sinal, () => void app.close().then(() => process.exit(0)));
}
