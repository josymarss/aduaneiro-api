# Aduaneiro: API

Backend do [aduaneiro-frontend](https://github.com/josymarss/aduaneiro-frontend): Pauta Aduaneira, cálculo de imposições, assistente, processos, documentos, facturação e notificações.

Node 24 (executa TypeScript directamente), Fastify 5 e SQLite. Em local usa um ficheiro; em produção, no Vercel, usa [Turso](https://turso.tech) (SQLite alojado).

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
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`: base de dados alojada. Quando existem, substituem `BASE_DADOS`. Obrigatórias no Vercel, onde o disco é temporário.
- `COOKIE_SEGURO=true` e `HOST=0.0.0.0` num servidor próprio, atrás de HTTPS. No Vercel o cookie já é seguro.

## Produção no Vercel

1. Importe este repositório no Vercel. O `vercel.json` já escolhe o Fastify.
2. No projecto, em Storage, ligue uma base de dados Turso. As duas variáveis `TURSO_*` são criadas pela integração e as tabelas no primeiro pedido.
3. Opcional: acrescente `OPENAI_API_KEY`. Faça novo deploy e confirme que `/v1/saude` responde.
4. No projecto do `aduaneiro-frontend`, defina `API_URL` com o endereço desta API (sem `/v1`) e faça novo deploy.

No Vercel cada pedido está limitado a 4,5 MB, por isso facturas maiores são recusadas. Os limites de tentativas são contados por instância.

## Organização

| Ficheiro | Papel |
| --- | --- |
| `src/pauta.ts` | Pesquisa e resolução de códigos |
| `src/regras.ts` | Regimes, IVA, restrições, documentos exigidos e prazos |
| `src/calculo.ts` | Direitos, IEC, emolumentos e IVA |
| `src/assistente/` | Extracção (IA ou regras), classificação e resposta |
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
