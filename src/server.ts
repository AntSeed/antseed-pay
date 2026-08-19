import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { createOnrampBuyUrl, OnrampError } from './onramp.js';
import { createPeerPayCheckoutUrl } from './peer-pay.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = path.resolve(__dirname, '../web');

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SUPPORTED_CHAINS = new Set(['base']);
const MIN_AMOUNT_USD = 2;
const MAX_AMOUNT_USD = 25_000;

interface SessionBody {
  address?: unknown;
  amount?: unknown;
  chain?: unknown;
}

interface CheckoutRequest {
  address: string;
  amount: number | undefined;
  chain: string;
}

type CheckoutRequestResult =
  | { ok: true; value: CheckoutRequest }
  | { ok: false; error: string };

function getCredentials(): { apiKeyId: string; apiKeySecret: string } | null {
  const apiKeyId = process.env.CDP_API_KEY_ID;
  const apiKeySecret = process.env.CDP_API_KEY_SECRET;
  if (!apiKeyId || !apiKeySecret) return null;
  return { apiKeyId, apiKeySecret };
}

function parseCheckoutRequest(rawBody: unknown): CheckoutRequestResult {
  const body = (rawBody ?? {}) as SessionBody;

  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (!EVM_ADDRESS_RE.test(address)) {
    return { ok: false, error: 'Invalid or missing destination address' };
  }

  const chain =
    typeof body.chain === 'string' && body.chain.length > 0
      ? body.chain.toLowerCase()
      : 'base';
  if (!SUPPORTED_CHAINS.has(chain)) {
    return { ok: false, error: `Unsupported chain: ${chain}` };
  }

  let amount: number | undefined;
  if (body.amount !== undefined && body.amount !== null && body.amount !== '') {
    const parsed = typeof body.amount === 'number' ? body.amount : Number(body.amount);
    if (!Number.isFinite(parsed) || parsed < MIN_AMOUNT_USD || parsed > MAX_AMOUNT_USD) {
      return {
        ok: false,
        error: `Amount must be between $${MIN_AMOUNT_USD} and $${MAX_AMOUNT_USD}`,
      };
    }
    amount = Math.round(parsed * 100) / 100;
  }

  return { ok: true, value: { address, amount, chain } };
}

export async function buildServer() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Belt and braces: keep auth material out of logs entirely.
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    trustProxy: true,
  });

  await app.register(rateLimit, { global: false });

  await app.register(fastifyStatic, {
    root: WEB_DIST,
    index: ['index.html'],
    wildcard: false,
  });

  app.get('/healthz', async () => ({ ok: true }));

  app.post(
    '/api/onramp/session',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      const creds = getCredentials();
      if (!creds) {
        request.log.error('CDP_API_KEY_ID / CDP_API_KEY_SECRET not configured');
        return reply.code(503).send({ error: 'Payment service is not configured' });
      }

      const parsed = parseCheckoutRequest(request.body);
      if (!parsed.ok) {
        return reply.code(400).send({ error: parsed.error });
      }

      try {
        const url = await createOnrampBuyUrl(parsed.value, creds);
        return reply.send({ url });
      } catch (err) {
        if (err instanceof OnrampError) {
          request.log.error({ status: err.statusCode }, err.message);
          return reply.code(502).send({ error: 'Could not start the Coinbase checkout' });
        }
        // The CDP SDK rejects malformed/placeholder keys before any network
        // call — surface that as a config problem, not a generic failure.
        const message = err instanceof Error ? err.message : 'unknown';
        if (/key format|key.*invalid|invalid.*key/i.test(message)) {
          request.log.error('CDP API key is missing or malformed');
          return reply.code(503).send({ error: 'Payments are not configured on this server yet' });
        }
        request.log.error({ err: message }, 'session error');
        return reply.code(500).send({ error: 'Internal error' });
      }
    },
  );

  app.post(
    '/api/peer-pay/checkout',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      const apiKey = process.env.ZKPAY_API_KEY;
      if (!apiKey) {
        request.log.error('ZKPAY_API_KEY not configured');
        return reply.code(503).send({ error: 'Peer Pay is not configured on this server yet' });
      }

      const parsed = parseCheckoutRequest(request.body);
      if (!parsed.ok) {
        return reply.code(400).send({ error: parsed.error });
      }
      if (parsed.value.amount === undefined) {
        return reply.code(400).send({ error: 'Amount is required for Peer Pay checkout' });
      }

      try {
        const url = await createPeerPayCheckoutUrl(
          { address: parsed.value.address, amount: parsed.value.amount },
          apiKey,
        );
        return reply.send({ url });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
        request.log.error({ err: message }, 'Peer Pay checkout error');
        return reply.code(502).send({ error: 'Could not start the Peer Pay checkout' });
      }
    },
  );

  return app;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '0.0.0.0';
  const app = await buildServer();
  try {
    await app.listen({ port, host });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
