# Aduaneiro: API

Backend do [aduaneiro-frontend](https://github.com/josymarss/aduaneiro-frontend): Pauta Aduaneira, cálculo de imposições, assistente, processos, documentos, facturação e notificações.

Node 24 (executa TypeScript directamente), Fastify 5 e SQLite ou Postgres. Em local usa um ficheiro; em produção, no Vercel, usa [Supabase](https://supabase.com) (Postgres). [Turso](https://turso.tech) também serve.

## Correr

```bash
npm install
npm run dev
```

Fica em http://127.0.0.1:4000. Testes e tipos:

```bash
npm test
```

```bash
npm run typecheck
```

## Configuração

Copie `.env.example` para `.env`. Tudo é opcional em local.

- `OPENAI_API_KEY`: com chave, a IA lê a mensagem e a factura. Sem chave, ou se o serviço falhar, responde o motor de regras local. O cálculo e os códigos são sempre validados aqui, nunca pelo modelo.
- `BASE_DADOS`: ficheiro SQLite, em local ou num servidor com disco persistente.
- `OPENAI_MODEL` e `OPENAI_MODEL_DIGITALIZADOS`: modelo para texto e modelo para imagens.
- `DATABASE_URL`: Supabase, pelo «Transaction pooler». Também aceita `POSTGRES_URL`, criada pela integração do Vercel. As tabelas nascem no primeiro pedido, com RLS activo.
- `DATABASE_CA`: certificado do Supabase. Sem ele a ligação vai cifrada, mas não confirma o servidor.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` e `TWILIO_VERIFY_SERVICE_SID`: validação do telefone. Com as três, a IA só abre a contas com telefone validado.
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`: base de dados alojada. Alternativa ao Supabase. No Vercel é obrigatória uma das duas, porque o disco é temporário.
- `COOKIE_SEGURO=true` e `HOST=0.0.0.0` num servidor próprio, atrás de HTTPS. No Vercel o cookie já é seguro.

## Produção no Vercel

1. Importe este repositório no Vercel. O `vercel.json` já escolhe o Fastify.
2. Crie um projecto no Supabase e copie o endereço do «Transaction pooler» para `DATABASE_URL`.
3. Opcional: acrescente `OPENAI_API_KEY`. Faça novo deploy e confirme que `/v1/saude` responde.
4. No projecto do `aduaneiro-frontend`, defina `API_URL` com o endereço desta API (sem `/v1`) e faça novo deploy.

No Vercel cada pedido está limitado a 4,5 MB, por isso facturas maiores são recusadas. Os limites de tentativas são contados por instância.

## IA sem gastar duas vezes

- Cada documento é lido uma vez. O resultado fica em `leituras_ia`, por empresa; o ficheiro não é guardado.
- As perguntas seguintes enviam só o resumo em JSON. Uma correcção curta («muda para o Lobito») resolve-se sem IA.
- Ao gravar um processo, os códigos confirmados ficam em `memoria_codigos` e passam à frente da proposta da IA.
- Taxas, prazos e câmbio nunca vêm da memória: são sempre calculados com as regras em vigor.
- A demonstração pública nunca usa IA. Mude `VERSAO` em `src/assistente/memoria.ts` quando mudar as instruções.

## Planos

Limites, preços e a conta de custos estão em `src/planos.ts`. Para mudar o plano de uma conta:

```bash
node --env-file-if-exists=.env scripts/plano.ts email@exemplo.com despachante
```

### Pagamentos

O cliente paga por Multicaixa Express e envia o comprovativo em «Subscrição». Uma pessoa da equipa confirma em «Pagamentos» e o plano fica activo por um mês. A API nunca cobra nem move dinheiro.

- `PAGAMENTO_EXPRESS`, `PAGAMENTO_TITULAR` e, se quiser, `PAGAMENTO_IBAN`: os dados mostrados ao cliente.
- Para dar a uma conta o direito de confirmar pagamentos:

```bash
node --env-file-if-exists=.env scripts/equipa.ts email@exemplo.com
```

## Organização

| Ficheiro | Papel |
| --- | --- |
| `src/pauta.ts` | Pesquisa e resolução de códigos |
| `src/regras.ts` | Regimes, IVA, restrições, documentos exigidos e prazos |
| `src/calculo.ts` | Direitos, IEC, emolumentos e IVA |
| `src/assistente/` | Extracção (IA ou regras), classificação e resposta |
| `src/assistente/memoria.ts` | Leituras guardadas, códigos confirmados e limites de IA |
| `src/planos.ts` | Planos, limites e custos |
| `src/subscricoes.ts` | Subscrição, comprovativos e confirmação |
| `src/telefone.ts` | Validação do telefone com o Twilio |
| `src/db.ts` | Base de dados: SQLite, Turso ou Supabase |
| `src/documentos/` | Documento Único, simulação, licença, instruções e lista, em PDF e DOCX |
| `src/processos.ts` | Processos, alertas e painel |
| `src/honorarios.ts` | Honorários mínimos da CDOA |
| `src/proformas.ts` | Proformas, aceitação pelo cliente e avisos de pagamento |
| `src/demo.ts` | Conta de demonstração isolada, apagada ao fim de 7 dias |
| `src/rotas.ts` | Rotas HTTP |

## Dados e limites

- Pauta (Decreto Legislativo Presidencial n.º 1/24), capítulos 1 a 17: 962 linhas nacionais com a taxa (`data/pauta.json`).
- Pauta, capítulos 18 a 97: 4.776 linhas nacionais lidas por OCR do Diário da República (`data/pauta-18-97.json`). Nas linhas dos capítulos 1 a 17 em que as duas leituras têm taxa, o mesmo processo não deu nenhuma diferença. 335 taxas ficaram ilegíveis e algumas linhas podem faltar: aparecem **por confirmar**. O sistema nunca inventa uma taxa: pede-a e guarda a que a empresa confirmar.
- Honorários: Tabela da CDOA (DR III Série n.º 116, de 26/06/2023), com o mínimo de Kz 45.000. A ligação entre o código pautal e a categoria da tabela é uma interpretação da aplicação e pode ser alterada em cada proforma.
- Facturação: só emite proformas. A factura oficial exige programa certificado pela AGT.
- IEC (Lei n.º 16/21): as taxas de bebidas espirituosas e tabaco foram substituídas pela Lei n.º 14/25 e estão por confirmar.
- A taxa mínima de 5% (Lei n.º 14/25, art. 31.º) aplica-se só em 2026. Reveja as regras a cada Orçamento.
- O câmbio automático é uma referência de mercado ([Rates By Exchange Rate API](https://www.exchangerate-api.com)). A liquidação usa a taxa de venda do BNA.
- O Documento Único é uma minuta. A submissão faz-se no ASYCUDA World.
