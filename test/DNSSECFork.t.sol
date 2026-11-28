// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ASIMainnetConfig} from "../script/ASIMainnetConfig.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";
import {DNSSECImpl} from "../contracts/ens/dnssec-oracle/DNSSECImpl.sol";
import {Algorithm} from "../contracts/ens/dnssec-oracle/algorithms/Algorithm.sol";
import {Digest} from "../contracts/ens/dnssec-oracle/digests/Digest.sol";

/// @notice Live-proof check against mainnet state. Proof fixtures come from tools/proof.mjs and are
///         only valid until their RRSIGs expire (days), so regenerate them before running:
///   node tools/proof.mjs TXT paypal.com test/fixtures/paypal.json
///   node tools/proof.mjs TXT bankofamerica.com test/fixtures/bofa.json
///   FORK_URL=https://ethereum-rpc.publicnode.com forge test --match-contract DNSSECFork --evm-version osaka
///   (osaka: the P-256 verifier uses the EIP-7951 precompile that mainnet has had since Fusaka)
contract DNSSECForkTest is Test, ASIMainnetConfig {
    DNSSEC constant ENS_ORACLE = DNSSEC(0x0fc3152971714E5ed7723FAFa650F86A4BaF30C5);
    DNSSECImpl ours;

    function setUp() public {
        string memory url = vm.envOr("FORK_URL", string(""));
        if (bytes(url).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(url);
        Config memory cfg = _mainnetConfig();
        ours = new DNSSECImpl(cfg.dnssecAnchors);
        for (uint256 i; i < cfg.algorithmIds.length; ++i) {
            ours.setAlgorithm(cfg.algorithmIds[i], Algorithm(cfg.algorithms[i]));
        }
        for (uint256 i; i < cfg.digestIds.length; ++i) {
            ours.setDigest(cfg.digestIds[i], Digest(cfg.digests[i]));
        }
    }

    function _load(string memory file) internal view returns (DNSSEC.RRSetWithSignature[] memory input) {
        string memory json = vm.readFile(file);
        bytes[] memory rrsets = vm.parseJsonBytesArray(json, ".rrsets");
        bytes[] memory sigs = vm.parseJsonBytesArray(json, ".sigs");
        input = new DNSSEC.RRSetWithSignature[](rrsets.length);
        for (uint256 i; i < rrsets.length; ++i) {
            input[i] = DNSSEC.RRSetWithSignature(rrsets[i], sigs[i]);
        }
    }

    function test_oursVerifiesP256Proof() public view {
        (bytes memory rrs,) = ours.verifyRRSet(_load("test/fixtures/paypal.json"));
        assertGt(rrs.length, 0);
    }

    function test_oursVerifiesRSAProof() public view {
        (bytes memory rrs,) = ours.verifyRRSet(_load("test/fixtures/bofa.json"));
        assertGt(rrs.length, 0);
    }

    /// Control: ENS's oracle has only pre-rollover anchors, so the same proof must fail there.
    function test_ensOracleRejectsPostRolloverProof() public {
        DNSSEC.RRSetWithSignature[] memory input = _load("test/fixtures/paypal.json");
        // fails at the very first step: the root DNSKEY set (signer ".") matches no trusted anchor
        vm.expectRevert(abi.encodeWithSelector(DNSSECImpl.NoMatchingProof.selector, hex"00"));
        ENS_ORACLE.verifyRRSet(input);
    }
}
