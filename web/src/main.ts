const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MIN_AMOUNT = 2;
const MAX_AMOUNT = 25_000;

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing element #${id}`);
  return node as T;
}

const card = el<HTMLElement>('card');
const invalidCard = el<HTMLElement>('invalid');
const amountStatic = el<HTMLElement>('amount-static');
const amountDisplay = el<HTMLElement>('amount-display');
const amountEditable = el<HTMLElement>('amount-editable');
const amountInput = el<HTMLInputElement>('amount-input');
const addressDisplay = el<HTMLElement>('address-display');
const peerPayButton = el<HTMLButtonElement>('peer-pay-button');
const peerPayLabel = el<HTMLElement>('peer-pay-label');
const coinbasePayButton = el<HTMLButtonElement>('coinbase-pay-button');
const coinbasePayLabel = el<HTMLElement>('coinbase-pay-label');
const errorBox = el<HTMLElement>('error');
const payButtons = [peerPayButton, coinbasePayButton];

const params = new URLSearchParams(window.location.search);
const address = (params.get('address') ?? '').trim();
const chain = (params.get('chain') ?? 'base').trim().toLowerCase() || 'base';

const rawAmount = params.get('amount');
const queryAmount =
  rawAmount !== null && rawAmount.trim() !== '' && Number.isFinite(Number(rawAmount))
    ? Number(rawAmount)
    : undefined;

function truncateAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function formatAmount(value: number): string {
  return value % 1 === 0
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function currentAmount(): number | undefined {
  if (queryAmount !== undefined) return queryAmount;
  const value = Number(amountInput.value);
  return Number.isFinite(value) ? value : undefined;
}

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function setPayButtonsDisabled(disabled: boolean): void {
  for (const button of payButtons) {
    button.disabled = disabled;
  }
}

function bindCheckoutButton(
  button: HTMLButtonElement,
  label: HTMLElement,
  endpoint: string,
  providerName: string,
  idleLabel: string,
): void {
  button.addEventListener('click', async () => {
    errorBox.hidden = true;

    const amount = currentAmount();
    if (amount === undefined || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
      showError(
        `Enter an amount between $${MIN_AMOUNT} and $${MAX_AMOUNT.toLocaleString('en-US')}.`,
      );
      return;
    }

    setPayButtonsDisabled(true);
    label.textContent = `Connecting to ${providerName}…`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, amount, chain }),
      });

      const data = (await response.json()) as { url?: unknown; error?: unknown };
      if (!response.ok || typeof data.url !== 'string') {
        const message =
          typeof data.error === 'string'
            ? data.error
            : `Could not start the ${providerName} checkout. Please try again.`;
        showError(message);
        return;
      }

      window.location.assign(data.url);
    } catch {
      showError('Could not connect to the payment service. Please try again.');
    } finally {
      setPayButtonsDisabled(false);
      label.textContent = idleLabel;
    }
  });
}

if (!EVM_ADDRESS_RE.test(address)) {
  invalidCard.hidden = false;
} else {
  card.hidden = false;
  addressDisplay.textContent = truncateAddress(address);

  if (queryAmount !== undefined) {
    amountDisplay.textContent = formatAmount(queryAmount);
    amountStatic.hidden = false;
  } else {
    amountEditable.hidden = false;
  }

  bindCheckoutButton(
    peerPayButton,
    peerPayLabel,
    '/api/peer-pay/checkout',
    'Peer Pay',
    'Pay with Peer Pay ↗',
  );
  bindCheckoutButton(
    coinbasePayButton,
    coinbasePayLabel,
    '/api/onramp/session',
    'Coinbase',
    'Pay with Coinbase ↗',
  );
}
