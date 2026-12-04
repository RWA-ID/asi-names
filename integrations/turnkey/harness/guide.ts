// The code of the "Use Turnkey wallets with ASI Names" guide, as one module.
// The MDX snippets are copied from here; run.ts drives it against a mainnet fork.

// --- Set up the Turnkey signer ----------------------------------------------------------------
import { Turnkey } from "@turnkey/sdk-server";
import { createAccount } from "@turnkey/viem";
import { createAsiClient } from "@asi-names/sdk";
import { createPublicClient, createWalletClient, http } from "viem";
import { mainnet } from "viem/chains";

export async function createAgent() {
  // The agent's own API key: a non-root user, so every signature goes through the policy engine.
  const agentClient = new Turnkey({
    apiBaseUrl: process.env.TURNKEY_API_BASE_URL!,
    apiPublicKey: process.env.TURNKEY_AGENT_API_PUBLIC_KEY!,
    apiPrivateKey: process.env.TURNKEY_AGENT_API_PRIVATE_KEY!,
    defaultOrganizationId: process.env.TURNKEY_ORGANIZATION_ID!,
  }).apiClient();

  // A viem account whose key stays in Turnkey.
  const account = await createAccount({
    client: agentClient,
    organizationId: process.env.TURNKEY_ORGANIZATION_ID!,
    signWith: process.env.TURNKEY_SIGN_WITH!,
  });

  // Every .asi record lives on Ethereum mainnet, whatever chain the agent pays on.
  const publicClient = createPublicClient({ chain: mainnet, transport: http(process.env.MAINNET_RPC_URL) });
  const walletClient = createWalletClient({ account, chain: mainnet, transport: http(process.env.MAINNET_RPC_URL) });
  const asi = createAsiClient({ publicClient });

  return { account, publicClient, walletClient, asi };
}

// --- Allow the agent to register names and pay named payees ------------------------------------
import { ASI_CONTRACTS, type AsiClient } from "@asi-names/sdk";
import { getAddress, parseEther, parseUnits } from "viem";

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/**
 * Resolve each .asi name to the address it holds for Base, then build the allowlist from those
 * addresses. A name with no address for Base stops the setup instead of being skipped.
 */
export async function resolvePayees(asi: AsiClient, names: string[]) {
  const payees: Record<string, `0x${string}`> = {};
  for (const name of names) {
    const address = await asi.getAddress(name, { chainId: 8453 });
    if (!address) throw new Error(`${name} has no address for Base`);
    payees[name] = getAddress(address);
  }
  return payees;
}

export async function createAgentPolicies(asi: AsiClient, payeeNames: string[]) {
  const rootClient = new Turnkey({
    apiBaseUrl: process.env.TURNKEY_API_BASE_URL!,
    apiPublicKey: process.env.TURNKEY_ROOT_API_PUBLIC_KEY!,
    apiPrivateKey: process.env.TURNKEY_ROOT_API_PRIVATE_KEY!,
    defaultOrganizationId: process.env.TURNKEY_ORGANIZATION_ID!,
  }).apiClient();

  const agent = getAddress(process.env.TURNKEY_SIGN_WITH!);
  const consensus = `approvers.any(user, user.id == '${process.env.TURNKEY_AGENT_USER_ID}')`;
  const payees = await resolvePayees(asi, payeeNames);
  const allowlist = Object.values(payees).map((a) => `'${a}'`).join(", ");

  const policies = [
    {
      // Commit to the controller, then register through the wrapped registrar, paying in ETH.
      policyName: "Agent: register .asi names",
      condition:
        `wallet_account.address == '${agent}' && activity.type == 'ACTIVITY_TYPE_SIGN_TRANSACTION_V2' && ` +
        `eth.tx.chain_id == 1 && eth.tx.to in ['${ASI_CONTRACTS.controller}', '${ASI_CONTRACTS.wrappedRegistrar}'] && ` +
        `eth.tx.value <= ${parseEther("0.01")}`,
    },
    {
      // x402 "exact" payments on Base are EIP-3009 USDC authorizations: bind the recipient and the amount.
      policyName: `Agent: pay ${payeeNames.join(", ")} in USDC on Base`,
      condition:
        `wallet_account.address == '${agent}' && activity.type == 'ACTIVITY_TYPE_SIGN_RAW_PAYLOAD_V2' && ` +
        `eth.eip_712.domain.chain_id == 8453 && eth.eip_712.domain.verifying_contract == '${USDC_BASE}' && ` +
        `eth.eip_712.primary_type == 'TransferWithAuthorization' && ` +
        `eth.eip_712.typed_message['to'] in [${allowlist}] && ` +
        `eth.eip_712.typed_message['value'] <= ${parseUnits("1", 6)}`,
    },
  ];

  for (const policy of policies) {
    await rootClient.createPolicy({ ...policy, effect: "EFFECT_ALLOW", consensus, notes: JSON.stringify(payees) });
  }
  return { payees, policies };
}

// --- Check the payee before paying -------------------------------------------------------------
import { verifyAsiPayee } from "@asi-names/payee";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import type { Account, Chain, PublicClient, Transport, WalletClient } from "viem";

/**
 * Pay for `url` only when the 402 names a .asi payee that holds: the name lists this origin, and
 * the payTo is the name's address for the chain. Build one client per request so the check uses
 * the origin the agent actually contacted, never a URL the server wrote into the challenge.
 */
export function payWithPayeeCheck(
  walletClient: WalletClient<Transport, Chain, Account>,
  publicClient: PublicClient,
  url: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
) {
  const origin = new URL(url).origin;
  const client = new x402Client();
  // Sign through viem's signTypedData action, not the account directly: the action adds the
  // EIP712Domain type, so Turnkey receives the whole domain (Base chain ID, USDC contract) and
  // the payee policy can match it. The account alone sends an empty domain.
  const signer = {
    address: walletClient.account.address,
    signTypedData: (typedData: Parameters<typeof walletClient.signTypedData>[0]) => walletClient.signTypedData(typedData),
  };
  client.register("eip155:*", new ExactEvmScheme(signer as never));

  client.onBeforePaymentCreation(async ({ paymentRequired, selectedRequirements }) => {
    const verdicts = await verifyAsiPayee(paymentRequired, origin, publicClient);
    if (!verdicts) return { abort: true, reason: "The 402 names no payee" };
    const index = paymentRequired.accepts.indexOf(selectedRequirements);
    const verdict = verdicts.find((v) => v.accepts_index === index);
    if (verdict?.verdict !== true) {
      return { abort: true, reason: `Payee ${verdict?.name ?? "?"} refused: ${verdict?.reason ?? "no verdict"}` };
    }
  });

  return wrapFetchWithPayment(fetchImpl, client)(url, init);
}
