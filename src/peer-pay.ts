import { createCheckout } from '@zkp2p/pay-sdk';

const PEER_PAY_API_BASE_URL = 'https://api.pay.peer.xyz';
const PEER_PAY_CHECKOUT_BASE_URL = 'https://pay.peer.xyz';
const PEER_PAY_REQUEST_TIMEOUT_MS = 8_000;
const BASE_CHAIN_ID = 8453;

export interface PeerPayCheckoutRequest {
  address: string;
  amount: number;
}

/** Create a hosted Peer Pay checkout that settles Base USDC to AntSeed. */
export async function createPeerPayCheckoutUrl(
  request: PeerPayCheckoutRequest,
  apiKey: string,
): Promise<string> {
  const checkout = await createCheckout(
    {
      requestedUsdcAmount: request.amount.toFixed(2),
      destinationAddress: request.address,
      destinationToken: 'USDC',
      destinationChainId: BASE_CHAIN_ID,
    },
    {
      apiBaseUrl: PEER_PAY_API_BASE_URL,
      checkoutBaseUrl: PEER_PAY_CHECKOUT_BASE_URL,
      apiKey,
      signal: AbortSignal.timeout(PEER_PAY_REQUEST_TIMEOUT_MS),
    },
  );

  return checkout.checkoutUrl;
}
