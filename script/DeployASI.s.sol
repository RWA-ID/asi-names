// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/Script.sol";
import {ASIMainnetConfig} from "./ASIMainnetConfig.sol";

/// @notice Full deploy (both phases). Mainnet phase 1 is already mined: use FinishASI.s.sol there.
///   forge script script/DeployASI.s.sol --rpc-url $RPC --private-key ... --broadcast --slow
contract DeployASI is ASIMainnetConfig {
    function run() external returns (Deployment memory d) {
        require(block.chainid != 1 || vm.envOr("REDEPLOY_MAINNET", false), "mainnet phase 1 exists: use FinishASI");
        Config memory cfg = _mainnetConfig();
        vm.startBroadcast();
        d = _deployASI(cfg);
        vm.stopBroadcast();
        console2.log("ENSRegistry            ", address(d.registry));
        console2.log("ASIRegistrarController ", address(d.controller));
        console2.log("UniversalResolver      ", address(d.universalResolver));
        console2.log("DNSSECImpl             ", address(d.dnssec));
        console2.log("ASIDNSClaim            ", address(d.dnsClaim));
    }
}
