// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ENS} from "../contracts/ens/registry/ENS.sol";
import {ENSRegistry} from "../contracts/ens/registry/ENSRegistry.sol";
import {Root} from "../contracts/ens/root/Root.sol";
import {BaseRegistrarImplementation} from "../contracts/ens/ethregistrar/BaseRegistrarImplementation.sol";
import {ReverseRegistrar} from "../contracts/ens/reverseRegistrar/ReverseRegistrar.sol";
import {DefaultReverseRegistrar} from "../contracts/ens/reverseRegistrar/DefaultReverseRegistrar.sol";
import {IReverseRegistrar} from "../contracts/ens/reverseRegistrar/IReverseRegistrar.sol";
import {IDefaultReverseRegistrar} from "../contracts/ens/reverseRegistrar/IDefaultReverseRegistrar.sol";
import {IStandaloneReverseRegistrar} from "../contracts/ens/reverseRegistrar/IStandaloneReverseRegistrar.sol";
import {DefaultReverseResolver} from "../contracts/ens/reverseResolver/DefaultReverseResolver.sol";
import {NameWrapper} from "../contracts/ens/wrapper/NameWrapper.sol";
import {INameWrapper} from "../contracts/ens/wrapper/INameWrapper.sol";
import {IMetadataService} from "../contracts/ens/wrapper/IMetadataService.sol";
import {StaticMetadataService} from "../contracts/ens/wrapper/StaticMetadataService.sol";
import {PublicResolver} from "../contracts/ens/resolvers/PublicResolver.sol";
import {UniversalResolver} from "../contracts/ens/universalResolver/UniversalResolver.sol";
import {GatewayProvider} from "../contracts/ens/ccipRead/GatewayProvider.sol";
import {IGatewayProvider} from "../contracts/ens/ccipRead/IGatewayProvider.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";
import {DNSSECImpl} from "../contracts/ens/dnssec-oracle/DNSSECImpl.sol";
import {Algorithm} from "../contracts/ens/dnssec-oracle/algorithms/Algorithm.sol";
import {Digest} from "../contracts/ens/dnssec-oracle/digests/Digest.sol";
import {ASIPriceOracle, IAggregatorV3} from "../contracts/asi/ASIPriceOracle.sol";
import {ASIRegistrarController} from "../contracts/asi/ASIRegistrarController.sol";
import {ASIDNSClaim} from "../contracts/asi/ASIDNSClaim.sol";
import {NameCoder} from "../contracts/ens/utils/NameCoder.sol";

/// @notice Deploys and wires the whole .asi system, then hands every role to the Safe.
///         Shared by script/DeployASI.s.sol and the tests, so tests exercise the real wiring.
abstract contract ASIDeploy {
    bytes32 internal constant ROOT = bytes32(0);
    bytes32 internal constant ASI_LABEL = keccak256("asi");
    bytes32 internal constant ASI_NODE = 0xbc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e;
    bytes32 internal constant REVERSE_LABEL = keccak256("reverse");
    bytes32 internal constant REVERSE_NODE = keccak256(abi.encodePacked(bytes32(0), keccak256("reverse")));
    bytes32 internal constant ADDR_LABEL = keccak256("addr");
    bytes32 internal constant DEFAULT_LABEL = keccak256("default");

    struct Config {
        address safe; // final owner of everything
        address deployer; // EOA that sends the txs; ends with NO roles
        IAggregatorV3 ethUsdFeed;
        uint256 maxFeedAge;
        uint256[4] rentPrices; // attoUSD per second: 1, 2, 3, 4+ chars
        uint256 startPremium; // attoUSD
        uint256 premiumDays;
        uint256 minCommitmentAge;
        uint256 maxCommitmentAge;
        address[] tokens; // accepted stablecoins
        DNSSEC dnssecOracle; // if zero, a DNSSECImpl is deployed with dnssecAnchors + the algorithms below
        bytes dnssecAnchors;
        uint8[] algorithmIds;
        address[] algorithms; // stateless ENS verifier contracts
        uint8[] digestIds;
        address[] digests;
        uint256 sunriseEnd;
        uint256 claimDuration;
        string metadataUri;
        bool lockTld; // permanently lock .asi to the BaseRegistrar in Root
        string[] reserveLabels; // trademark labels held for the sunrise
        string[] reserveDomains; // matching DNS domains, e.g. "apple.com"
    }

    struct Deployment {
        ENSRegistry registry;
        Root root;
        BaseRegistrarImplementation base;
        ReverseRegistrar reverseRegistrar;
        DefaultReverseRegistrar defaultReverseRegistrar;
        DefaultReverseResolver defaultReverseResolver;
        NameWrapper nameWrapper;
        ASIPriceOracle priceOracle;
        ASIRegistrarController controller;
        PublicResolver publicResolver;
        GatewayProvider gatewayProvider;
        UniversalResolver universalResolver;
        ASIDNSClaim dnsClaim;
        DNSSECImpl dnssec; // zero if an external oracle was used
    }

    /// @dev Every call must come from cfg.deployer (vm.startBroadcast / vm.startPrank).
    function _deployASI(Config memory cfg) internal returns (Deployment memory d) {
        d = _deployCore(cfg);
        _finishASI(cfg, d);
    }

    /// @dev Phase 1: exactly the 18 transactions mined on mainnet on 2026-11-28 (nonces 1215-1232;
    ///      nonce 1233, the first step of phase 2, also mined before the run was stopped).
    ///      Do not reorder or add to it; script/FinishASI.s.sol resumes after it.
    function _deployCore(Config memory cfg) internal returns (Deployment memory d) {
        // Registry and Root. The deployer owns the root node only until Root takes it.
        d.registry = new ENSRegistry();
        d.root = new Root(d.registry);
        d.registry.setOwner(ROOT, address(d.root));
        d.root.setController(cfg.deployer, true);

        // Reverse: deployer holds "reverse" while wiring, then gives addr.reverse to the ReverseRegistrar.
        d.root.setSubnodeOwner(REVERSE_LABEL, cfg.deployer);
        d.reverseRegistrar = new ReverseRegistrar(d.registry);
        d.registry.setSubnodeOwner(REVERSE_NODE, ADDR_LABEL, address(d.reverseRegistrar));

        // .asi BaseRegistrar (ERC-721)
        d.base = new BaseRegistrarImplementation(d.registry, ASI_NODE);
        d.root.setSubnodeOwner(ASI_LABEL, address(d.base));

        // NameWrapper (claims its own reverse record for the deployer, moved to the Safe below)
        d.nameWrapper = new NameWrapper(
            d.registry, d.base, IMetadataService(address(new StaticMetadataService(cfg.metadataUri)))
        );
        d.base.addController(address(d.nameWrapper));

        // default.reverse: one primary name for every EVM chain (ENSIP-19)
        d.defaultReverseRegistrar = new DefaultReverseRegistrar();
        d.defaultReverseResolver =
            new DefaultReverseResolver(IStandaloneReverseRegistrar(address(d.defaultReverseRegistrar)));
        d.registry.setSubnodeRecord(
            REVERSE_NODE, DEFAULT_LABEL, cfg.safe, address(d.defaultReverseResolver), 0
        );
        // Wildcard (ENSIP-10) on "reverse": {addr}.{anyEvmCoinType}.reverse falls back to the
        // default primary name, so a primary name set once works on every EVM chain.
        d.registry.setResolver(REVERSE_NODE, address(d.defaultReverseResolver));

        // Pricing + controller
        d.priceOracle = new ASIPriceOracle(
            cfg.ethUsdFeed, cfg.maxFeedAge, cfg.rentPrices, cfg.startPremium, cfg.premiumDays
        );
        d.controller = new ASIRegistrarController(
            d.base,
            d.priceOracle,
            cfg.minCommitmentAge,
            cfg.maxCommitmentAge,
            IReverseRegistrar(address(d.reverseRegistrar)),
            IDefaultReverseRegistrar(address(d.defaultReverseRegistrar)),
            d.registry
        );
    }

    /// @dev Phase 2: wiring, resolvers, DNSSEC oracle, sunrise, reservations, hand-off to the Safe.
    function _finishASI(Config memory cfg, Deployment memory d) internal {
        // Idempotent: on mainnet this tx (nonce 1233) mined just after phase 1 was stopped.
        if (!d.base.controllers(address(d.controller))) d.base.addController(address(d.controller));
        d.reverseRegistrar.setController(address(d.controller), true);
        d.defaultReverseRegistrar.setController(address(d.controller), true);
        for (uint256 i; i < cfg.tokens.length; ++i) {
            d.controller.setToken(cfg.tokens[i], true);
        }

        // Public resolver (addr records per EVM chain via ENSIP-11 coin types)
        d.publicResolver = new PublicResolver(
            d.registry, INameWrapper(address(d.nameWrapper)), address(d.controller), address(d.reverseRegistrar)
        );
        d.reverseRegistrar.setDefaultResolver(address(d.publicResolver));

        // Universal resolver, fully onchain: the batch gateway list is empty.
        d.gatewayProvider = new GatewayProvider(cfg.safe, new string[](0));
        d.universalResolver =
            new UniversalResolver(cfg.safe, d.registry, IGatewayProvider(address(d.gatewayProvider)));

        // DNSSEC oracle (ENS DNSSECImpl code, anchors for the current root KSKs)
        DNSSEC oracle = cfg.dnssecOracle;
        if (address(oracle) == address(0)) {
            d.dnssec = new DNSSECImpl(cfg.dnssecAnchors);
            for (uint256 i; i < cfg.algorithmIds.length; ++i) {
                d.dnssec.setAlgorithm(cfg.algorithmIds[i], Algorithm(cfg.algorithms[i]));
            }
            for (uint256 i; i < cfg.digestIds.length; ++i) {
                d.dnssec.setDigest(cfg.digestIds[i], Digest(cfg.digests[i]));
            }
            oracle = DNSSEC(address(d.dnssec));
        }

        // Trademark sunrise
        d.dnsClaim = new ASIDNSClaim(oracle, d.base, cfg.sunriseEnd, cfg.claimDuration);
        d.base.addController(address(d.dnsClaim));
        _reserve(cfg, d);

        _handOff(cfg, d);
    }

    uint256 internal constant RESERVE_BATCH = 40;

    /// @dev Reserved while the deployer still owns ASIDNSClaim, in batches of 40 to stay under block gas.
    function _reserve(Config memory cfg, Deployment memory d) private {
        uint256 n = cfg.reserveLabels.length;
        require(n == cfg.reserveDomains.length, "reserve length mismatch");
        for (uint256 start; start < n; start += RESERVE_BATCH) {
            uint256 end = start + RESERVE_BATCH > n ? n : start + RESERVE_BATCH;
            string[] memory labels = new string[](end - start);
            bytes[] memory dns = new bytes[](end - start);
            for (uint256 i = start; i < end; ++i) {
                labels[i - start] = cfg.reserveLabels[i];
                dns[i - start] = NameCoder.encode(cfg.reserveDomains[i]);
            }
            d.dnsClaim.reserve(labels, dns);
        }
    }

    function _handOff(Config memory cfg, Deployment memory d) private {
        // Reverse records the contracts claimed for the deployer -> Safe
        d.registry.setOwner(d.reverseRegistrar.node(address(d.nameWrapper)), cfg.safe);
        d.registry.setOwner(d.reverseRegistrar.node(address(d.publicResolver)), cfg.safe);
        // "reverse" node -> Safe
        d.root.setSubnodeOwner(REVERSE_LABEL, cfg.safe);

        if (cfg.lockTld) d.root.lock(ASI_LABEL);

        // Root: the Safe becomes controller + owner, and the deployer loses its role
        d.root.setController(cfg.safe, true);
        d.root.setController(cfg.deployer, false);
        d.root.transferOwnership(cfg.safe);

        d.base.transferOwnership(cfg.safe);
        d.nameWrapper.transferOwnership(cfg.safe);
        d.reverseRegistrar.transferOwnership(cfg.safe);
        d.defaultReverseRegistrar.transferOwnership(cfg.safe);
        d.priceOracle.transferOwnership(cfg.safe);
        d.controller.transferOwnership(cfg.safe);
        d.dnsClaim.transferOwnership(cfg.safe);
        if (address(d.dnssec) != address(0)) d.dnssec.setOwner(cfg.safe);
        // UniversalResolver + GatewayProvider were constructed with the Safe as owner.
    }

    /// @dev DS anchors for the root KSKs, wire format (same encoding as ENS's deploy script).
    ///      20326 = KSK-2017, 38696 = KSK-2024 (signs the root DNSKEY set since the Oct 2026 rollover).
    ///      Digests match https://data.iana.org/root-anchors/root-anchors.xml.
    function _rootAnchors() internal pure returns (bytes memory) {
        return abi.encodePacked(
            hex"00002b000100000e1000244f660802",
            hex"e06d44b80b8f1d39a95c0b0d7c65d08458e880409bbc683457104237c7f8ec8d",
            hex"00002b000100000e1000249728" hex"0802",
            hex"683d2d0acb8c9b712a1948b27f741219298d0a450d612c483af444a4c0fb2b16"
        );
    }

    /// @dev $/year -> attoUSD/second
    function _perYear(uint256 usd) internal pure returns (uint256) {
        return (usd * 1e18) / 365 days;
    }
}
