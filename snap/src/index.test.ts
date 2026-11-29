import { installSnap } from '@metamask/snaps-jest';

// Live mainnet reads: x402.asi points at its owner on every EVM chain through the default record.
const X402 = '0x0104c88Ea4f55c26df89F5cd3eC62F3C8288D69b';

describe('onNameLookup', () => {
  it('resolves a .asi name on Ethereum', async () => {
    const { onNameLookup } = await installSnap();
    const res = await onNameLookup({ chainId: 'eip155:1', domain: 'x402.asi' });
    expect(res).toRespondWith({ resolvedAddresses: [{ resolvedAddress: X402, protocol: '.asi Names', domainName: 'x402.asi' }] });
  });

  it('resolves the same name on Base and Arbitrum via the all-EVM default record', async () => {
    const { onNameLookup } = await installSnap();
    for (const chainId of ['eip155:8453', 'eip155:42161'] as const) {
      const res = await onNameLookup({ chainId, domain: 'X402.asi' });
      expect(res).toRespondWith({ resolvedAddresses: [{ resolvedAddress: X402, protocol: '.asi Names', domainName: 'x402.asi' }] });
    }
  });

  it('returns null for unregistered names, names without an address, and non-.asi input', async () => {
    const { onNameLookup } = await installSnap();
    for (const domain of ['this-name-is-not-registered-asi-snap.asi', 'names.asi', 'vitalik.eth']) {
      expect(await onNameLookup({ chainId: 'eip155:1', domain })).toRespondWith(null);
    }
  });

  it('returns null for non-EVM and malformed chain ids', async () => {
    const { onNameLookup } = await installSnap();
    for (const chainId of ['bip122:000000000019d6689c085ae165831e93', 'eip155:0', 'eip155:2147483648'] as const) {
      expect(await onNameLookup({ chainId, domain: 'x402.asi' })).toRespondWith(null);
    }
  });

  it('reverse: shows the verified primary name for an address on any EVM chain', async () => {
    const { onNameLookup } = await installSnap();
    for (const chainId of ['eip155:1', 'eip155:8453'] as const) {
      const res = await onNameLookup({ chainId, address: X402.toLowerCase() });
      expect(res).toRespondWith({ resolvedDomains: [{ resolvedDomain: 'x402.asi', protocol: '.asi Names' }] });
    }
  });

  it('reverse: no primary name set returns null', async () => {
    const { onNameLookup } = await installSnap();
    const res = await onNameLookup({ chainId: 'eip155:1', address: '0x000000000000000000000000000000000000dEaD' });
    expect(res).toRespondWith(null);
  });
});
