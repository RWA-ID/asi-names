#!/usr/bin/env bash
# Fetches thirdweb's marketplace source and its libraries at fixed commits into auction/lib (gitignored).
set -euo pipefail
cd "$(dirname "$0")"
TW=0da770f27209774061e118401e8b9796ead97ced
if [ ! -d lib/thirdweb ]; then
  git clone -q --filter=blob:none --no-checkout https://github.com/thirdweb-dev/contracts.git lib/thirdweb
  git -C lib/thirdweb checkout -q $TW
  git -C lib/thirdweb submodule update --init --depth 1 lib/openzeppelin-contracts lib/openzeppelin-contracts-upgradeable lib/dynamic-contracts lib/solady
  git -C lib/thirdweb/lib/dynamic-contracts submodule update --init --depth 1 lib/sstore2
fi
[ "$(git -C lib/thirdweb rev-parse HEAD)" = $TW ] || { echo "lib/thirdweb is not at $TW"; exit 1; }
[ -z "$(git -C lib/thirdweb status --porcelain -- contracts)" ] || { echo "lib/thirdweb/contracts was modified"; exit 1; }
[ -d ../lib/forge-std ] || { echo "forge-std missing: see the main README"; exit 1; }
echo "thirdweb source ready at $TW"
