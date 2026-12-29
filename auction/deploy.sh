#!/usr/bin/env bash
# Dry run by default; --send deploys. Usage: KEY_FILE=path/to/.env KEY_NAME=PRIVATE_KEY ./deploy.sh [--send]
set -euo pipefail
cd "$(dirname "$0")"
export FOUNDRY_DISABLE_NIGHTLY_WARNING=1
DEPLOYER=0x5f11a48230f7CdaB91A2361576239091E4b1165b
RPC=${RPC_URL:-https://ethereum-rpc.publicnode.com}
: "${KEY_FILE:?set KEY_FILE to the env file that holds the deployer key}"
K=$(sed -nE "s/^(export )?${KEY_NAME:-PRIVATE_KEY}=[\"']?(0x)?([0-9a-fA-F]{64})[\"']?[[:space:]]*$/0x\3/p" "$KEY_FILE" | head -1)
[ -n "$K" ] || { echo "no key named ${KEY_NAME:-PRIVATE_KEY} in that file"; exit 1; }
./setup.sh
export DEPLOYER_KEY=$K
flags=(--rpc-url "$RPC" --sender $DEPLOYER --slow)
# MAX_FEE: never pay more than this per gas, e.g. 0.085gwei
[ -n "${MAX_FEE:-}" ] && flags+=(--with-gas-price "$MAX_FEE" --priority-gas-price 0.001gwei)
[ "${1:-}" = --send ] && flags+=(--broadcast)
forge script script/DeployAuction.s.sol "${flags[@]}" 2>&1 | grep -vF "$K" | grep -E 'logic|implementation|AUCTION|Estimated|SUCCESSFUL|SIMULATION|rror|insufficient|Hash|Paid' || { echo "deploy failed"; exit 1; }
