#!/bin/sh
# Post-deploy check of the live mainnet .asi system. Every line must say OK.
#   sh tools/verify-onchain.sh <PublicResolver> <UniversalResolver> <DNSSECImpl> <ASIDNSClaim> <GatewayProvider>
R=${RPC_URL:-https://ethereum-rpc.publicnode.com}
SAFE=0x589198Af132Aa196866478677535EE2F343a945C
DEP=0x5f11a48230f7CdaB91A2361576239091E4b1165b
REG=0x0B37f0F4f16d495449a1B276d0e49a7b47778a61
ROOT=0x41d9199feEEa1E127d1A8b351B6f09010ca569dE
RR=0xD5776A1E861723a43f6C85048E159D7C14Ee9F5E
BASE=0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12
NW=0xDbD333d657a56fA884Df3661B14460C8d9165b5E
DRR=0xBEa7cD170314A6a22FEda3547cE8FE9C57E15bf9
DRRES=0x9834C10b40acfac53624a89f7C0606710f6b68c7
PO=0x7cA636391B8cC4da9c5a93308Bc60fe09af8cfe7
CTL=0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB
PR=$1; UR=$2; DNS=$3; CLAIM=$4; GW=$5
ASI=$(cast namehash asi); REV=$(cast namehash reverse)

fail=0
eq() { a=$(echo "$2" | tr A-F a-f); b=$(echo "$3" | tr A-F a-f); if [ "$a" = "$b" ]; then echo "OK   $1"; else echo "FAIL $1: got $2 want $3"; fail=1; fi; }
c() { cast call "$@" --rpc-url $R; }

eq "registry root -> Root"            "$(c $REG 'owner(bytes32)(address)' 0x0000000000000000000000000000000000000000000000000000000000000000)" $ROOT
eq "registry .asi -> BaseRegistrar"   "$(c $REG 'owner(bytes32)(address)' $ASI)" $BASE
eq "registry reverse -> Safe"         "$(c $REG 'owner(bytes32)(address)' $REV)" $SAFE
eq "reverse resolver = default"       "$(c $REG 'resolver(bytes32)(address)' $REV)" $DRRES
eq "Root owner"                       "$(c $ROOT 'owner()(address)')" $SAFE
eq "Root controller Safe"             "$(c $ROOT 'controllers(address)(bool)' $SAFE)" true
eq "Root controller deployer"         "$(c $ROOT 'controllers(address)(bool)' $DEP)" false
eq ".asi locked"                      "$(c $ROOT 'locked(bytes32)(bool)' $(cast keccak asi))" true
for X in BASE NW RR DRR PO CTL CLAIM; do eval A=\$$X; eq "$X owner" "$(c $A 'owner()(address)')" $SAFE; done
eq "DNSSECImpl owner"                 "$(c $DNS 'owner()(address)')" $SAFE
eq "GatewayProvider owner"            "$(c $GW 'owner()(address)')" $SAFE
eq "Base controller: controller"      "$(c $BASE 'controllers(address)(bool)' $CTL)" true
eq "Base controller: claim"           "$(c $BASE 'controllers(address)(bool)' $CLAIM)" true
eq "Base controller: wrapper"         "$(c $BASE 'controllers(address)(bool)' $NW)" true
eq "Base controller: deployer"        "$(c $BASE 'controllers(address)(bool)' $DEP)" false
eq "RR controller: controller"        "$(c $RR 'controllers(address)(bool)' $CTL)" true
eq "RR controller: deployer"          "$(c $RR 'controllers(address)(bool)' $DEP)" false
eq "DRR controller: controller"       "$(c $DRR 'controllers(address)(bool)' $CTL)" true
eq "RR default resolver"              "$(c $RR 'defaultResolver()(address)')" $PR
eq "USDC accepted (6)"                "$(c $CTL 'tokenDecimals(address)(uint8)' 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48)" 6
eq "USDT accepted (6)"                "$(c $CTL 'tokenDecimals(address)(uint8)' 0xdAC17F958D2ee523a2206206994597C13D831ec7)" 6
eq "claim oracle = our DNSSECImpl"    "$(c $CLAIM 'oracle()(address)')" $DNS
eq "apple.asi held by claim"          "$(c $BASE 'ownerOf(uint256)(address)' $(cast keccak apple))" $CLAIM
eq "x402fi.asi held by claim"         "$(c $BASE 'ownerOf(uint256)(address)' $(cast keccak x402fi))" $CLAIM
eq "botnames.asi held by claim"       "$(c $BASE 'ownerOf(uint256)(address)' $(cast keccak botnames))" $CLAIM
eq "available(apple) = false"         "$(c $CTL 'available(string)(bool)' apple)" false
eq "available(a) = true"              "$(c $CTL 'available(string)(bool)' a)" true
echo "4-char price/yr (wei): $(c $CTL 'rentPrice(string,uint256)((uint256,uint256))' abcd 31536000)"
[ $fail = 0 ] && echo "ALL OK" || { echo "SOME CHECKS FAILED"; exit 1; }
