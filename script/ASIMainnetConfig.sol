// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";
import {ASIDeploy} from "./ASIDeploy.sol";
import {IAggregatorV3} from "../contracts/asi/ASIPriceOracle.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";

/// @notice Mainnet parameters shared by DeployASI (full deploy) and FinishASI (resume after phase 1).
abstract contract ASIMainnetConfig is Script, ASIDeploy {
    function _mainnetConfig() internal view returns (Config memory cfg) {
        address[] memory tokens = new address[](2);
        tokens[0] = vm.envOr("USDC", address(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48));
        tokens[1] = vm.envOr("USDT", address(0xdAC17F958D2ee523a2206206994597C13D831ec7));

        string memory json = vm.readFile(vm.envOr("RESERVE_FILE", string("reserve/reserve.json")));

        // Stateless ENS mainnet verifier contracts (read from ENS DNSSECImpl 0x0fc3...30C5).
        uint8[] memory algIds = new uint8[](4);
        address[] memory algs = new address[](4);
        (algIds[0], algs[0]) = (5, 0x58E0383E21f25DaB957F6664240445A514E9f5e8); // RSASHA1
        (algIds[1], algs[1]) = (7, 0x58E0383E21f25DaB957F6664240445A514E9f5e8); // RSASHA1-NSEC3
        (algIds[2], algs[2]) = (8, 0xaee0E2c4d5AB2fc164C8b0Cc8D3118C1c752C95E); // RSASHA256
        (algIds[3], algs[3]) = (13, 0xB091C4F6FAc16eDDA5Ee1E0f4738f80011905878); // P256SHA256
        uint8[] memory digIds = new uint8[](2);
        address[] memory digs = new address[](2);
        (digIds[0], digs[0]) = (1, 0x9c9fcEa62bD0A723b62A2F1e98dE0Ee3df813619); // SHA1
        (digIds[1], digs[1]) = (2, 0xCFe6edBD47a032585834A6921D1d05CB70FcC36d); // SHA256

        cfg = Config({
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
            // ENS's oracle 0x0fc3...30C5 only trusts KSK 19036/20326 and cannot verify the root
            // since the Oct 2026 KSK rollover, so we deploy our own with the current anchors.
            dnssecOracle: DNSSEC(vm.envOr("DNSSEC_ORACLE", address(0))),
            dnssecAnchors: _rootAnchors(),
            algorithmIds: algIds,
            algorithms: algs,
            digestIds: digIds,
            digests: digs,
            sunriseEnd: vm.envOr("SUNRISE_END", block.timestamp + 60 days),
            claimDuration: 365 days,
            metadataUri: vm.envOr("METADATA_URI", string("https://metadata.asi.example/{id}")),
            lockTld: vm.envOr("LOCK_TLD", true),
            reserveLabels: vm.parseJsonStringArray(json, ".labels"),
            reserveDomains: vm.parseJsonStringArray(json, ".domains")
        });
        require(cfg.safe.code.length > 0, "ASI_SAFE has no code on this chain");
        require(cfg.sunriseEnd > block.timestamp + 7 days, "SUNRISE_END too soon");
    }
}
