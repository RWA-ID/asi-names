// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/Script.sol";
import {ASIMainnetConfig} from "./ASIMainnetConfig.sol";
import {ENSRegistry} from "../contracts/ens/registry/ENSRegistry.sol";
import {Root} from "../contracts/ens/root/Root.sol";
import {BaseRegistrarImplementation} from "../contracts/ens/ethregistrar/BaseRegistrarImplementation.sol";
import {ReverseRegistrar} from "../contracts/ens/reverseRegistrar/ReverseRegistrar.sol";
import {DefaultReverseRegistrar} from "../contracts/ens/reverseRegistrar/DefaultReverseRegistrar.sol";
import {DefaultReverseResolver} from "../contracts/ens/reverseResolver/DefaultReverseResolver.sol";
import {NameWrapper} from "../contracts/ens/wrapper/NameWrapper.sol";
import {ASIPriceOracle} from "../contracts/asi/ASIPriceOracle.sol";
import {ASIRegistrarController} from "../contracts/asi/ASIRegistrarController.sol";

/// @notice Resumes the mainnet deploy after phase 1 (19 txs mined 2026-11-28, deployer nonces 1215-1233),
///         which was stopped before ASIDNSClaim was created against ENS's stale DNSSEC oracle.
///   forge script script/FinishASI.s.sol --rpc-url $RPC --private-key ... --broadcast --slow
contract FinishASI is ASIMainnetConfig {
    address constant DEPLOYER = 0x5f11a48230f7CdaB91A2361576239091E4b1165b;

    function run() external {
        require(block.chainid == 1, "mainnet only");
        require(msg.sender == DEPLOYER, "sender must be the phase-1 deployer");

        Deployment memory d;
        d.registry = ENSRegistry(0x0B37f0F4f16d495449a1B276d0e49a7b47778a61);
        d.root = Root(0x41d9199feEEa1E127d1A8b351B6f09010ca569dE);
        d.reverseRegistrar = ReverseRegistrar(0xD5776A1E861723a43f6C85048E159D7C14Ee9F5E);
        d.base = BaseRegistrarImplementation(0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12);
        d.nameWrapper = NameWrapper(0xDbD333d657a56fA884Df3661B14460C8d9165b5E);
        d.defaultReverseRegistrar = DefaultReverseRegistrar(0xBEa7cD170314A6a22FEda3547cE8FE9C57E15bf9);
        d.defaultReverseResolver = DefaultReverseResolver(0x9834C10b40acfac53624a89f7C0606710f6b68c7);
        d.priceOracle = ASIPriceOracle(0x7cA636391B8cC4da9c5a93308Bc60fe09af8cfe7);
        d.controller = ASIRegistrarController(0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB);

        // Phase-1 state must be exactly as left: deployer owns everything, nothing wired past tx 17.
        require(d.registry.owner(bytes32(0)) == address(d.root), "root node");
        require(d.root.owner() == DEPLOYER && d.root.controllers(DEPLOYER), "root owner");
        require(d.registry.owner(ASI_NODE) == address(d.base), ".asi owner");
        require(d.registry.owner(REVERSE_NODE) == DEPLOYER, "reverse owner");
        require(d.registry.resolver(REVERSE_NODE) == address(d.defaultReverseResolver), "reverse resolver");
        require(d.base.owner() == DEPLOYER && d.base.controllers(address(d.nameWrapper)), "base");
        require(!d.reverseRegistrar.controllers(address(d.controller)), "phase 2 already past tx 18");
        require(d.controller.tokenDecimals(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48) == 0, "tokens already set");
        require(d.priceOracle.owner() == DEPLOYER && d.controller.owner() == DEPLOYER, "oracle/controller owner");
        require(address(d.controller.prices()) == address(d.priceOracle), "controller oracle");
        require(address(d.controller.base()) == address(d.base), "controller base");

        Config memory cfg = _mainnetConfig();
        vm.startBroadcast();
        _finishASI(cfg, d);
        vm.stopBroadcast();

        console2.log("PublicResolver         ", address(d.publicResolver));
        console2.log("GatewayProvider        ", address(d.gatewayProvider));
        console2.log("UniversalResolver      ", address(d.universalResolver));
        console2.log("DNSSECImpl             ", address(d.dnssec));
        console2.log("ASIDNSClaim            ", address(d.dnsClaim));
        console2.log("sunriseEnd             ", cfg.sunriseEnd);
        console2.log("reserved               ", cfg.reserveLabels.length);
    }
}
