// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {ASIDeploy} from "./ASIDeploy.sol";
import {IAggregatorV3} from "../contracts/asi/ASIPriceOracle.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";

/// @notice Deploys .asi to mainnet or Sepolia.
///
///   Mainnet defaults (override any of them with an env var):
///     ASI_SAFE        0x589198Af132Aa196866478677535EE2F343a945C  (2-of-3 Safe v1.5.0)
///     ETH_USD_FEED    0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419  (Chainlink ETH/USD)
///     DNSSEC_ORACLE   0x0fc3152971714E5ed7723FAFa650F86A4BaF30C5  (ENS DNSSECImpl)
///     USDC / USDT     0xA0b8...eB48 / 0xdAC1...1ec7
///   Defaults:
///     SUNRISE_END     now + 60 days (trademark sunrise close)
///     LOCK_TLD        true: .asi is permanently locked to the BaseRegistrar (cannot be undone)
///     RESERVE_FILE    reserve/reserve.json (brand labels -> DNS domains)
///   Optional:
///     METADATA_URI    NameWrapper metadata URI
///
///   forge script script/DeployASI.s.sol --rpc-url $RPC --account <keystore> --broadcast --verify
contract DeployASI is Script, ASIDeploy {
    function run() external returns (Deployment memory d) {
        bool mainnet = block.chainid == 1;
        require(mainnet || vm.envOr("ALLOW_NON_MAINNET", false), "set ALLOW_NON_MAINNET=true off mainnet");

        address[] memory tokens = new address[](2);
        tokens[0] = vm.envOr("USDC", address(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48));
        tokens[1] = vm.envOr("USDT", address(0xdAC17F958D2ee523a2206206994597C13D831ec7));

        string memory json = vm.readFile(vm.envOr("RESERVE_FILE", string("reserve/reserve.json")));
        string[] memory reserveLabels = vm.parseJsonStringArray(json, ".labels");
        string[] memory reserveDomains = vm.parseJsonStringArray(json, ".domains");

        Config memory cfg = Config({
            safe: vm.envOr("ASI_SAFE", address(0x589198Af132Aa196866478677535EE2F343a945C)),
            deployer: msg.sender,
            ethUsdFeed: IAggregatorV3(vm.envOr("ETH_USD_FEED", address(0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419))),
            maxFeedAge: 3 hours, // feed heartbeat is 1h
            rentPrices: [_perYear(300), _perYear(100), _perYear(25), _perYear(3)],
            startPremium: 100_000_000 ether, // $100M decaying over 21 days, like ENS
            premiumDays: 21,
            minCommitmentAge: 60,
            maxCommitmentAge: 1 days,
            tokens: tokens,
            dnssecOracle: DNSSEC(vm.envOr("DNSSEC_ORACLE", address(0x0fc3152971714E5ed7723FAFa650F86A4BaF30C5))),
            sunriseEnd: vm.envOr("SUNRISE_END", block.timestamp + 60 days),
            claimDuration: 365 days,
            metadataUri: vm.envOr("METADATA_URI", string("https://metadata.asi.example/{id}")),
            lockTld: vm.envOr("LOCK_TLD", true),
            reserveLabels: reserveLabels,
            reserveDomains: reserveDomains
        });
        require(cfg.sunriseEnd > block.timestamp + 7 days, "SUNRISE_END too soon");
        require(cfg.safe.code.length > 0, "ASI_SAFE has no code on this chain");

        vm.startBroadcast();
        d = _deployASI(cfg);
        vm.stopBroadcast();

        console2.log("ENSRegistry            ", address(d.registry));
        console2.log("Root                   ", address(d.root));
        console2.log("BaseRegistrar (ERC-721)", address(d.base));
        console2.log("NameWrapper            ", address(d.nameWrapper));
        console2.log("ASIPriceOracle         ", address(d.priceOracle));
        console2.log("ASIRegistrarController ", address(d.controller));
        console2.log("PublicResolver         ", address(d.publicResolver));
        console2.log("ReverseRegistrar       ", address(d.reverseRegistrar));
        console2.log("DefaultReverseRegistrar", address(d.defaultReverseRegistrar));
        console2.log("DefaultReverseResolver ", address(d.defaultReverseResolver));
        console2.log("UniversalResolver      ", address(d.universalResolver));
        console2.log("ASIDNSClaim            ", address(d.dnsClaim));
        console2.log("Reserved names         ", reserveLabels.length);
    }
}
