import assert from 'node:assert/strict';
import test from 'node:test';
import { createPeerPayCheckoutUrl } from '../src/peer-pay.js';
import { buildServer } from '../src/server.js';

test('creates an exact-USDC Peer Pay checkout for the AntSeed wallet', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.equal(input, 'https://api.pay.peer.xyz/api/v1/orders');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(init?.headers, {
      'Content-Type': 'application/json',
      'X-API-Key': 'merchant-key',
    });
    assert.deepEqual(JSON.parse(String(init?.body)), {
      requestedUsdcAmount: '20.00',
      destinationAddress: '0x1111111111111111111111111111111111111111',
      destinationToken: 'USDC',
      destinationChainId: 8453,
      successUrl: null,
      cancelUrl: null,
      notes: null,
    });

    return new Response(
      JSON.stringify({
        success: true,
        responseObject: {
          order: { id: 'order_123' },
          orderToken: 'order_token_123',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });

  const url = await createPeerPayCheckoutUrl(
    {
      address: '0x1111111111111111111111111111111111111111',
      amount: 20,
    },
    'merchant-key',
  );

  assert.equal(
    url,
    'https://pay.peer.xyz/?order=order_123&token=order_token_123',
  );
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('rejects a missing Peer Pay amount before calling the upstream API', async (t) => {
  process.env.ZKPAY_API_KEY = 'merchant-key';
  process.env.LOG_LEVEL = 'silent';
  t.after(() => {
    delete process.env.ZKPAY_API_KEY;
    delete process.env.LOG_LEVEL;
  });

  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response());
  const app = await buildServer();
  t.after(async () => {
    await app.close();
  });

  const response = await app.inject({
    method: 'POST',
    url: '/api/peer-pay/checkout',
    payload: {
      address: '0x1111111111111111111111111111111111111111',
      chain: 'base',
    },
  });

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.json(), { error: 'Amount is required for Peer Pay checkout' });
  assert.equal(fetchMock.mock.callCount(), 0);
});
