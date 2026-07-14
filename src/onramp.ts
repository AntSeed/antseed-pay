/**
 * Coinbase CDP Onramp session-token client.
 *
 * Session tokens are single-use, expire after 5 minutes, and MUST be minted
 * server-side: the JWT that authorizes the request is signed with the CDP API
 * secret, which must never reach a client.
 *
 * Endpoint: POST https://api.developer.coinbase.com/onramp/v1/token
 * Auth:     Authorization: Bearer <JWT> — JWT signed with the CDP API secret
 *           (Ed25519 or ES256, handled by @coinbase/cdp-sdk/auth generateJwt).
 * Docs:     https://docs.cdp.coinbase.com/api-reference/rest-api/onramp-offramp/create-session-token
 *           https://docs.cdp.coinbase.com/get-started/authentication/jwt-authentication
 */
import { generateJwt } from '@coinbase/cdp-sdk/auth';

const ONRAMP_HOST = 'api.developer.coinbase.com';
const ONRAMP_TOKEN_PATH = '/onramp/v1/token';
// ONRAMP_SANDBOX=1 targets Coinbase's sandbox checkout: the session token is
// minted the same way (real CDP API keys still required), but payment is
// simulated — card 4242 4242 4242 4242 succeeds, any 6-digit phone code
// verifies, and no real USDC is delivered.
const PAY_BASE_URL = process.env.ONRAMP_SANDBOX === '1'
  ? 'https://pay-sandbox.coinbase.com/buy/select-asset'
  : 'https://pay.coinbase.com/buy/select-asset';

export interface OnrampSessionRequest {
  /** EVM destination address (buyer hot wallet). */
  address: string;
  /** Optional purchase amount in USD. */
  amount?: number;
  /** Onramp network id. Only "base" is supported. */
  chain: string;
}

export interface OnrampCredentials {
  apiKeyId: string;
  apiKeySecret: string;
}

export class OnrampError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'OnrampError';
  }
}

interface SessionTokenResponse {
  token?: string;
  channel_id?: string;
  channelId?: string;
}

/**
 * Mint a single-use Onramp session token and return the one-click
 * pay.coinbase.com buy URL for USDC on the requested network.
 */
export async function createOnrampBuyUrl(
  req: OnrampSessionRequest,
  creds: OnrampCredentials,
): Promise<string> {
  const jwt = await generateJwt({
    apiKeyId: creds.apiKeyId,
    apiKeySecret: creds.apiKeySecret,
    requestMethod: 'POST',
    requestHost: ONRAMP_HOST,
    requestPath: ONRAMP_TOKEN_PATH,
    expiresIn: 120,
  });

  const response = await fetch(`https://${ONRAMP_HOST}${ONRAMP_TOKEN_PATH}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      addresses: [{ address: req.address, blockchains: [req.chain] }],
      assets: ['USDC'],
    }),
  });

  if (!response.ok) {
    // Never include response bodies or credentials in thrown errors — the
    // status code is enough for the client and the logs.
    throw new OnrampError(
      `Coinbase Onramp session-token request failed (HTTP ${response.status})`,
      response.status,
    );
  }

  const data = (await response.json()) as SessionTokenResponse;
  if (!data.token) {
    throw new OnrampError('Coinbase Onramp response did not include a session token', 502);
  }

  const url = new URL(PAY_BASE_URL);
  url.searchParams.set('sessionToken', data.token);
  url.searchParams.set('defaultAsset', 'USDC');
  url.searchParams.set('defaultNetwork', req.chain);
  url.searchParams.set('fiatCurrency', 'USD');
  if (req.amount !== undefined) {
    url.searchParams.set('presetFiatAmount', String(req.amount));
  }
  return url.toString();
}
