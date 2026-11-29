// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ASIDeploy} from "../script/ASIDeploy.sol";
import {MockFeed, MockUSD, MockDNSSEC} from "./Mocks.sol";
import {IAggregatorV3, ASIPriceOracle} from "../contracts/asi/ASIPriceOracle.sol";
import {ASIRegistrarController} from "../contracts/asi/ASIRegistrarController.sol";
import {ASIDNSClaim} from "../contracts/asi/ASIDNSClaim.sol";
import {IETHRegistrarController} from "../contracts/ens/ethregistrar/IETHRegistrarController.sol";
import {IPriceOracle} from "../contracts/ens/ethregistrar/IPriceOracle.sol";
import {IAddressResolver} from "../contracts/ens/resolvers/profiles/IAddressResolver.sol";
import {IAddrResolver} from "../contracts/ens/resolvers/profiles/IAddrResolver.sol";
import {IContentHashResolver} from "../contracts/ens/resolvers/profiles/IContentHashResolver.sol";
import {ITextResolver} from "../contracts/ens/resolvers/profiles/ITextResolver.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";
import {NameCoder} from "../contracts/ens/utils/NameCoder.sol";
import {ASIWrappedRegistrar} from "../contracts/asi/ASIWrappedRegistrar.sol";
import {ASIMetadataService, INameWrapperNames} from "../contracts/asi/ASIMetadataService.sol";
import {INameWrapper} from "../contracts/ens/wrapper/INameWrapper.sol";
import {IMetadataService} from "../contracts/ens/wrapper/IMetadataService.sol";

contract ASITest is Test, ASIDeploy {
    uint256 constant COIN_DEFAULT = 0x80000000;
    uint256 constant COIN_BASE = 0x80000000 | 8453;
    uint256 constant COIN_ARB = 0x80000000 | 42161;
    uint256 constant ETH_USD = 2000e8; // $2000

    address safe = makeAddr("safe");
    address deployer = makeAddr("deployer");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    MockFeed feed;
    MockUSD usdc;
    MockUSD usdt;
    MockDNSSEC dnssec;
    Deployment d;
    uint256 sunriseEnd;
    ASIWrappedRegistrar wreg;
    ASIMetadataService meta;

    function setUp() public {
        vm.warp(1_800_000_000);
        // Safe must look like a contract for nothing here, but give it code anyway.
        vm.etch(safe, hex"00");
        feed = new MockFeed(int256(ETH_USD));
        usdc = new MockUSD("USDC");
        usdt = new MockUSD("USDT");
        dnssec = new MockDNSSEC();
        sunriseEnd = block.timestamp + 30 days;

        address[] memory tokens = new address[](2);
        tokens[0] = address(usdc);
        tokens[1] = address(usdt);

        Config memory cfg = Config({
            safe: safe,
            deployer: deployer,
            ethUsdFeed: IAggregatorV3(address(feed)),
            maxFeedAge: 3 hours,
            rentPrices: [_perYear(300), _perYear(100), _perYear(25), _perYear(3)],
            startPremium: 100_000_000 ether,
            premiumDays: 21,
            minCommitmentAge: 60,
            maxCommitmentAge: 1 days,
            tokens: tokens,
            dnssecOracle: DNSSEC(address(dnssec)),
            dnssecAnchors: "",
            algorithmIds: new uint8[](0),
            algorithms: new address[](0),
            digestIds: new uint8[](0),
            digests: new address[](0),
            sunriseEnd: sunriseEnd,
            claimDuration: 365 days,
            metadataUri: "https://meta/{id}",
            lockTld: true,
            reserveLabels: vm.parseJsonStringArray(vm.readFile("reserve/reserve.json"), ".labels"),
            reserveDomains: vm.parseJsonStringArray(vm.readFile("reserve/reserve.json"), ".domains")
        });
        vm.startPrank(deployer, deployer);
        d = _deployASI(cfg);
        vm.stopPrank();

        // Post-deploy Safe actions on mainnet: card art + wrapped registrar as NameWrapper controller.
        wreg = new ASIWrappedRegistrar(d.controller, INameWrapper(address(d.nameWrapper)), safe);
        meta = new ASIMetadataService(INameWrapperNames(address(d.nameWrapper)));
        vm.startPrank(safe);
        d.nameWrapper.setController(address(wreg), true);
        d.nameWrapper.setMetadataService(IMetadataService(address(meta)));
        vm.stopPrank();

        vm.deal(alice, 100 ether);
        usdc.mint(alice, 10_000e6);
        usdt.mint(alice, 10_000e6);
    }

    // ------------------------------------------------------------ helpers

    function _node(string memory label) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(ASI_NODE, keccak256(bytes(label))));
    }

    function _reg(string memory label, address owner, uint256 duration, bytes[] memory data, uint8 reverse)
        internal
        view
        returns (IETHRegistrarController.Registration memory r)
    {
        r = IETHRegistrarController.Registration({
            label: label,
            owner: owner,
            duration: duration,
            secret: keccak256(abi.encode(label, owner)),
            resolver: address(d.publicResolver),
            data: data,
            reverseRecord: reverse,
            referrer: bytes32(0)
        });
    }

    function _commit(IETHRegistrarController.Registration memory r) internal {
        d.controller.commit(d.controller.makeCommitment(r));
        vm.warp(block.timestamp + 61);
        feed.set(int256(ETH_USD)); // keep feed fresh after warps
    }

    function _defaultAddrData(string memory label, address a) internal pure returns (bytes[] memory data) {
        data = new bytes[](1);
        data[0] = abi.encodeWithSignature("setAddr(bytes32,uint256,bytes)", _node(label), COIN_DEFAULT, abi.encodePacked(a));
    }

    function _registerETH(string memory label, address owner, bytes[] memory data, uint8 reverse) internal {
        IETHRegistrarController.Registration memory r = _reg(label, owner, 365 days, data, reverse);
        vm.startPrank(owner);
        _commit(r);
        IPriceOracle.Price memory p = d.controller.rentPrice(label, 365 days);
        d.controller.register{value: p.base + p.premium}(r);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ wiring / ownership

    function test_everythingOwnedBySafe() public view {
        assertEq(d.registry.owner(ROOT), address(d.root));
        assertEq(d.registry.owner(ASI_NODE), address(d.base));
        assertEq(d.registry.owner(REVERSE_NODE), safe);
        assertEq(d.root.owner(), safe);
        assertTrue(d.root.controllers(safe));
        assertFalse(d.root.controllers(deployer));
        assertTrue(d.root.locked(ASI_LABEL));
        assertEq(d.base.owner(), safe);
        assertEq(d.nameWrapper.owner(), safe);
        assertEq(d.reverseRegistrar.owner(), safe);
        assertEq(d.defaultReverseRegistrar.owner(), safe);
        assertEq(d.priceOracle.owner(), safe);
        assertEq(d.controller.owner(), safe);
        assertEq(d.dnsClaim.owner(), safe);
        assertEq(d.gatewayProvider.owner(), safe);
        assertEq(d.gatewayProvider.gateways().length, 0);
        assertEq(d.registry.owner(d.reverseRegistrar.node(address(d.nameWrapper))), safe);
        assertEq(d.registry.owner(d.reverseRegistrar.node(address(d.publicResolver))), safe);
        assertEq(d.registry.owner(d.reverseRegistrar.node(address(d.universalResolver))), safe);
        assertFalse(d.reverseRegistrar.controllers(deployer));
        assertFalse(d.defaultReverseRegistrar.controllers(deployer));
        assertFalse(d.base.controllers(deployer));
    }

    function test_deployerCannotTouchAnything() public {
        vm.startPrank(deployer);
        vm.expectRevert();
        d.root.setSubnodeOwner(keccak256("evil"), deployer);
        vm.expectRevert();
        d.base.addController(deployer);
        vm.expectRevert();
        d.priceOracle.setRentPrices([uint256(0), 0, 0, 0]);
        vm.expectRevert();
        d.controller.setToken(address(usdc), false);
        vm.stopPrank();
    }

    function test_lockedTldCannotBeReassignedEvenBySafe() public {
        vm.prank(safe);
        vm.expectRevert();
        d.root.setSubnodeOwner(ASI_LABEL, safe);
    }

    // ------------------------------------------------------------ pricing

    function test_usdPricesPerYear() public view {
        assertApproxEqAbs(d.priceOracle.priceUSD("a", 0, 365 days).base, 300e18, 1e10);
        assertApproxEqAbs(d.priceOracle.priceUSD("ab", 0, 365 days).base, 100e18, 1e10);
        assertApproxEqAbs(d.priceOracle.priceUSD("abc", 0, 365 days).base, 25e18, 1e10);
        assertApproxEqAbs(d.priceOracle.priceUSD("abcd", 0, 365 days).base, 3e18, 1e10);
        assertApproxEqAbs(d.priceOracle.priceUSD("superintelligence", 0, 365 days).base, 3e18, 1e10);
        // unicode counts characters, not bytes: 3 emoji = 3-char tier
        assertApproxEqAbs(d.priceOracle.priceUSD(unicode"🤖🧠⚡", 0, 365 days).base, 25e18, 1e10);
    }

    function test_ethPriceUsesFeed() public view {
        // $300 at $2000/ETH = 0.15 ETH
        assertApproxEqAbs(d.controller.rentPrice("a", 365 days).base, 0.15 ether, 1e9);
    }

    function test_tokenPrices() public view {
        (uint256 b,) = d.controller.rentPriceInToken("abcd", 365 days, address(usdc));
        assertEq(b, 3e6); // rounded up to whole micro-USDC
        (b,) = d.controller.rentPriceInToken("a", 365 days, address(usdt));
        assertEq(b, 300e6);
    }

    function test_staleFeedReverts() public {
        feed.setUpdatedAt(block.timestamp - 4 hours);
        vm.expectRevert();
        d.controller.rentPrice("abcd", 365 days);
    }

    function test_safeCanChangePrices() public {
        vm.prank(safe);
        d.priceOracle.setRentPrices([_perYear(500), _perYear(100), _perYear(25), _perYear(3)]);
        assertApproxEqAbs(d.priceOracle.priceUSD("a", 0, 365 days).base, 500e18, 1e10);
    }

    // ------------------------------------------------------------ registration

    function test_registerOneCharWithETH_resolvesOnEveryEVMChain() public {
        _registerETH("x", alice, _defaultAddrData("x", alice), 0);
        assertEq(d.base.ownerOf(uint256(keccak256("x"))), alice);
        assertEq(d.registry.owner(_node("x")), alice);

        bytes memory name = NameCoder.encode("x.asi");
        // one default EVM record answers for mainnet, Base and Arbitrum
        (bytes memory res,) = d.universalResolver.resolve(name, abi.encodeCall(IAddrResolver.addr, (_node("x"))));
        assertEq(abi.decode(res, (address)), alice);
        (res,) = d.universalResolver.resolve(name, abi.encodeCall(IAddressResolver.addr, (_node("x"), COIN_BASE)));
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(alice));
        (res,) = d.universalResolver.resolve(name, abi.encodeCall(IAddressResolver.addr, (_node("x"), COIN_ARB)));
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(alice));
    }

    function test_perChainOverride() public {
        _registerETH("alice", alice, _defaultAddrData("alice", alice), 0);
        vm.prank(alice);
        d.publicResolver.setAddr(_node("alice"), COIN_BASE, abi.encodePacked(bob));
        bytes memory name = NameCoder.encode("alice.asi");
        (bytes memory res,) =
            d.universalResolver.resolve(name, abi.encodeCall(IAddressResolver.addr, (_node("alice"), COIN_BASE)));
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(bob));
        (res,) = d.universalResolver.resolve(name, abi.encodeCall(IAddressResolver.addr, (_node("alice"), COIN_ARB)));
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(alice));
    }

    function test_refundsExcessETH() public {
        IETHRegistrarController.Registration memory r = _reg("abcd", alice, 365 days, new bytes[](0), 0);
        vm.startPrank(alice);
        _commit(r);
        uint256 before = alice.balance;
        IPriceOracle.Price memory p = d.controller.rentPrice("abcd", 365 days);
        d.controller.register{value: 1 ether}(r);
        vm.stopPrank();
        assertEq(before - alice.balance, p.base);
        assertEq(address(d.controller).balance, p.base);
    }

    function test_registerWithUSDC() public {
        IETHRegistrarController.Registration memory r =
            _reg("agent", alice, 365 days, _defaultAddrData("agent", alice), 0);
        vm.startPrank(alice);
        _commit(r);
        usdc.approve(address(d.controller), 3e6);
        d.controller.registerWithToken(r, address(usdc));
        vm.stopPrank();
        assertEq(d.base.ownerOf(uint256(keccak256("agent"))), alice);
        assertEq(usdc.balanceOf(address(d.controller)), 3e6);

        d.controller.withdrawToken(usdc);
        assertEq(usdc.balanceOf(safe), 3e6);
    }

    function test_unacceptedTokenReverts() public {
        MockUSD junk = new MockUSD("JUNK");
        IETHRegistrarController.Registration memory r = _reg("agent", alice, 365 days, new bytes[](0), 0);
        vm.startPrank(alice);
        _commit(r);
        vm.expectRevert(abi.encodeWithSelector(ASIRegistrarController.TokenNotAccepted.selector, address(junk)));
        d.controller.registerWithToken(r, address(junk));
        vm.stopPrank();
    }

    function test_commitRevealEnforced() public {
        IETHRegistrarController.Registration memory r = _reg("abcd", alice, 365 days, new bytes[](0), 0);
        vm.startPrank(alice);
        d.controller.commit(d.controller.makeCommitment(r));
        vm.expectRevert(); // too new
        d.controller.register{value: 1 ether}(r);
        vm.stopPrank();
    }

    function test_cannotRegisterTaken() public {
        _registerETH("taken", alice, new bytes[](0), 0);
        assertFalse(d.controller.available("taken"));
        IETHRegistrarController.Registration memory r = _reg("taken", bob, 365 days, new bytes[](0), 0);
        vm.deal(bob, 1 ether);
        vm.startPrank(bob);
        _commit(r);
        vm.expectRevert(abi.encodeWithSelector(ASIRegistrarController.NameNotAvailable.selector, "taken"));
        d.controller.register{value: 1 ether}(r);
        vm.stopPrank();
    }

    function test_renewWithToken() public {
        _registerETH("abcd", alice, new bytes[](0), 0);
        uint256 exp = d.base.nameExpires(uint256(keccak256("abcd")));
        vm.startPrank(bob);
        usdt.mint(bob, 3e6);
        usdt.approve(address(d.controller), 3e6);
        d.controller.renewWithToken("abcd", 365 days, bytes32(0), address(usdt)); // anyone can renew
        vm.stopPrank();
        assertEq(d.base.nameExpires(uint256(keccak256("abcd"))), exp + 365 days);
    }

    function test_expiryPremiumDecays() public {
        _registerETH("abcd", alice, new bytes[](0), 0);
        uint256 exp = d.base.nameExpires(uint256(keccak256("abcd")));
        vm.warp(exp + 90 days + 1);
        feed.set(int256(ETH_USD));
        uint256 p0 = d.priceOracle.priceUSD("abcd", exp, 365 days).premium;
        assertGt(p0, 99_000_000e18);
        vm.warp(exp + 90 days + 10 days);
        feed.set(int256(ETH_USD));
        uint256 p10 = d.priceOracle.priceUSD("abcd", exp, 365 days).premium;
        assertLt(p10, p0 / 1000);
        vm.warp(exp + 90 days + 22 days);
        feed.set(int256(ETH_USD));
        assertEq(d.priceOracle.priceUSD("abcd", exp, 365 days).premium, 0);
    }

    // ------------------------------------------------------------ primary names

    function test_defaultPrimaryNameOnEveryChain() public {
        _registerETH("alice", alice, _defaultAddrData("alice", alice), 2); // default.reverse bit
        (string memory primary,,) = d.universalResolver.reverse(abi.encodePacked(alice), COIN_BASE);
        assertEq(primary, "alice.asi");
        (primary,,) = d.universalResolver.reverse(abi.encodePacked(alice), COIN_ARB);
        assertEq(primary, "alice.asi");
        (primary,,) = d.universalResolver.reverse(abi.encodePacked(alice), 60);
        assertEq(primary, "alice.asi");
    }

    function test_ethPrimaryName() public {
        _registerETH("alice", alice, _defaultAddrData("alice", alice), 1); // addr.reverse bit
        (string memory primary,,) = d.universalResolver.reverse(abi.encodePacked(alice), 60);
        assertEq(primary, "alice.asi");
    }

    // ------------------------------------------------------------ NameWrapper

    function test_wrapAndCreateSubname() public {
        _registerETH("lab", alice, new bytes[](0), 0);
        vm.startPrank(alice);
        d.base.setApprovalForAll(address(d.nameWrapper), true);
        d.nameWrapper.wrapETH2LD("lab", alice, 0, address(d.publicResolver));
        assertEq(d.nameWrapper.ownerOf(uint256(_node("lab"))), alice);
        assertEq(d.nameWrapper.names(_node("lab")), bytes("\x03lab\x03asi\x00"));
        d.nameWrapper.setSubnodeRecord(_node("lab"), "agent", bob, address(d.publicResolver), 0, 0, 0);
        vm.stopPrank();
        bytes32 sub = keccak256(abi.encodePacked(_node("lab"), keccak256("agent")));
        assertEq(d.nameWrapper.ownerOf(uint256(sub)), bob);
        vm.prank(bob);
        d.publicResolver.setAddr(sub, COIN_DEFAULT, abi.encodePacked(bob));
        (bytes memory res,) = d.universalResolver.resolve(
            NameCoder.encode("agent.lab.asi"), abi.encodeCall(IAddressResolver.addr, (sub, COIN_BASE))
        );
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(bob));
    }

    // ------------------------------------------------------------ trademark sunrise

    function _txtRR(string memory domain, address owner) internal pure returns (bytes memory) {
        bytes memory name = NameCoder.encode(string.concat("_asi.", domain));
        bytes memory txt = bytes(string.concat("a=", _lowerHex(owner)));
        return abi.encodePacked(name, uint16(16), uint16(1), uint32(3600), uint16(txt.length + 1), uint8(txt.length), txt);
    }

    function _lowerHex(address a) internal pure returns (string memory) {
        bytes memory h = "0123456789abcdef";
        bytes memory s = new bytes(42);
        s[0] = "0";
        s[1] = "x";
        for (uint256 i; i < 20; ++i) {
            uint8 b = uint8(bytes20(a)[i]);
            s[2 + i * 2] = h[b >> 4];
            s[3 + i * 2] = h[b & 0x0f];
        }
        return string(s);
    }

    function _reserveAcme() internal {
        string[] memory labels = new string[](1);
        labels[0] = "acme";
        bytes[] memory dns = new bytes[](1);
        dns[0] = NameCoder.encode("acme.com");
        vm.prank(safe);
        d.dnsClaim.reserve(labels, dns);
    }

    function test_reservedNameBlockedForPublic() public {
        _reserveAcme();
        assertFalse(d.controller.available("acme"));
        assertEq(d.base.ownerOf(uint256(keccak256("acme"))), address(d.dnsClaim));
    }

    function test_proveAndClaim() public {
        _reserveAcme();
        dnssec.load(_txtRR("acme.com", bob), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        address got = d.dnsClaim.proveAndClaim("acme", NameCoder.encode("acme.com"), proof);
        assertEq(got, bob);
        uint256 id = uint256(keccak256("acme"));
        assertEq(d.base.ownerOf(id), bob);
        assertEq(d.registry.owner(_node("acme")), bob);
        assertEq(d.base.nameExpires(id), sunriseEnd + 365 days);
    }

    function test_claimRejectsWrongDomain() public {
        _reserveAcme();
        dnssec.load(_txtRR("acme.xyz", bob), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        vm.expectRevert(abi.encodeWithSelector(ASIDNSClaim.WrongDomain.selector, "acme"));
        d.dnsClaim.proveAndClaim("acme", NameCoder.encode("acme.xyz"), proof);
    }

    function test_claimRejectsRecordForOtherName() public {
        _reserveAcme();
        // signed TXT exists, but at _asi.evil.com rather than _asi.acme.com
        dnssec.load(_txtRR("evil.com", bob), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        vm.expectRevert(ASIDNSClaim.NoOwnerRecord.selector);
        d.dnsClaim.proveAndClaim("acme", NameCoder.encode("acme.com"), proof);
    }

    function test_claimAfterSunriseReverts() public {
        _reserveAcme();
        vm.warp(sunriseEnd);
        dnssec.load(_txtRR("acme.com", bob), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        vm.expectRevert(ASIDNSClaim.SunriseOver.selector);
        d.dnsClaim.proveAndClaim("acme", NameCoder.encode("acme.com"), proof);
    }

    function test_unreservedLabelCannotBeClaimed() public {
        dnssec.load(_txtRR("notabrand.com", bob), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        vm.expectRevert(abi.encodeWithSelector(ASIDNSClaim.NotReserved.selector, "notabrand"));
        d.dnsClaim.proveAndClaim("notabrand", NameCoder.encode("notabrand.com"), proof);
    }

    function test_manualAssignBySafe() public {
        _reserveAcme();
        vm.prank(safe);
        d.dnsClaim.assign("acme", alice);
        assertEq(d.base.ownerOf(uint256(keccak256("acme"))), alice);
    }

    function test_onlySafeReservesOrAssigns() public {
        string[] memory labels = new string[](1);
        labels[0] = "acme";
        bytes[] memory dns = new bytes[](1);
        dns[0] = NameCoder.encode("acme.com");
        vm.prank(alice);
        vm.expectRevert();
        d.dnsClaim.reserve(labels, dns);
        _reserveAcme();
        vm.prank(alice);
        vm.expectRevert();
        d.dnsClaim.assign("acme", alice);
    }

    function test_brandListReservedAtDeploy() public view {
        string[] memory labels = vm.parseJsonStringArray(vm.readFile("reserve/reserve.json"), ".labels");
        assertEq(labels.length, 161);
        for (uint256 i; i < labels.length; ++i) {
            assertEq(d.base.ownerOf(uint256(keccak256(bytes(labels[i])))), address(d.dnsClaim), labels[i]);
            assertFalse(d.controller.available(labels[i]), labels[i]);
        }
        assertEq(d.dnsClaim.claimDomain(keccak256("robotid")), keccak256(NameCoder.encode("robotid.tech")));
        assertEq(d.dnsClaim.claimDomain(keccak256("yournames")), keccak256(NameCoder.encode("yournames.io")));
        assertEq(d.dnsClaim.claimDomain(keccak256("apple")), keccak256(NameCoder.encode("apple.com")));
    }

    function test_reservedBrandClaimViaTXT() public {
        dnssec.load(_txtRR("x402fi.dev", deployer), uint32(block.timestamp));
        DNSSEC.RRSetWithSignature[] memory proof;
        d.dnsClaim.proveAndClaim("x402fi", NameCoder.encode("x402fi.dev"), proof);
        assertEq(d.base.ownerOf(uint256(keccak256("x402fi"))), deployer);
    }

    // ------------------------------------------------------------ IPFS hosting

    function test_ipfsContenthashResolves() public {
        // ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi (EIP-1577: 0xe301 + CIDv1)
        bytes memory ch = hex"e3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f";
        bytes[] memory data = new bytes[](2);
        data[0] = abi.encodeWithSignature("setAddr(bytes32,uint256,bytes)", _node("site"), COIN_DEFAULT, abi.encodePacked(alice));
        data[1] = abi.encodeWithSignature("setContenthash(bytes32,bytes)", _node("site"), ch);
        _registerETH("site", alice, data, 0);
        (bytes memory res,) = d.universalResolver.resolve(
            NameCoder.encode("site.asi"), abi.encodeCall(IContentHashResolver.contenthash, (_node("site")))
        );
        assertEq(abi.decode(res, (bytes)), ch);
    }

    function test_safeCanSwapOracle() public {
        MockDNSSEC other = new MockDNSSEC();
        vm.prank(alice);
        vm.expectRevert();
        d.dnsClaim.setOracle(other);
        vm.prank(safe);
        d.dnsClaim.setOracle(other);
        assertEq(address(d.dnsClaim.oracle()), address(other));
    }

    function test_unclaimedReservedNameReturnsToMarket() public {
        _reserveAcme();
        vm.warp(sunriseEnd + 90 days + 1);
        feed.set(int256(ETH_USD));
        assertTrue(d.controller.available("acme"));
    }

    // ------------------------------------------------------------ wrapped registrar

    function _wargs(string memory label, address owner) internal view returns (ASIWrappedRegistrar.RegisterArgs memory a) {
        a = ASIWrappedRegistrar.RegisterArgs({
            label: label,
            wrappedOwner: owner,
            duration: 365 days,
            userSecret: keccak256(abi.encode("s", label)),
            resolver: address(d.publicResolver),
            data: _defaultAddrData(label, owner),
            ownerControlledFuses: 0,
            referrer: bytes32(0)
        });
    }

    function _wregisterETH(string memory label, address owner) internal {
        ASIWrappedRegistrar.RegisterArgs memory a = _wargs(label, owner);
        vm.startPrank(owner);
        d.controller.commit(wreg.makeCommitment(a));
        vm.warp(block.timestamp + 61);
        feed.set(int256(ETH_USD));
        IPriceOracle.Price memory p = d.controller.rentPrice(label, 365 days);
        wreg.register{value: p.base + p.premium + 1 ether}(a);
        vm.stopPrank();
    }

    function test_wrappedRegister_ownsWrappedToken_andHasArt() public {
        uint256 before = alice.balance;
        _wregisterETH("x402xyz", alice);
        uint256 id = uint256(_node("x402xyz"));
        assertEq(d.nameWrapper.ownerOf(id), alice);
        assertEq(d.base.ownerOf(uint256(keccak256("x402xyz"))), address(d.nameWrapper));
        assertEq(d.registry.owner(_node("x402xyz")), address(d.nameWrapper));
        assertEq(before - alice.balance, d.controller.rentPrice("x402xyz", 365 days).base); // excess refunded
        // records written at registration resolve on every EVM chain
        (bytes memory res,) = d.universalResolver.resolve(
            NameCoder.encode("x402xyz.asi"), abi.encodeCall(IAddressResolver.addr, (_node("x402xyz"), COIN_BASE))
        );
        assertEq(abi.decode(res, (bytes)), abi.encodePacked(alice));
        // card art comes from the onchain metadata service
        assertEq(d.nameWrapper.names(_node("x402xyz")), bytes("\x07x402xyz\x03asi\x00"));
        string memory u = d.nameWrapper.uri(id);
        assertEq(keccak256(bytes(u)), keccak256(bytes(meta.uri(id))));
        assertEq(vm.parseJsonString(meta.json("x402xyz.asi"), ".name"), "x402xyz.asi");
        // the owner can manage records directly
        vm.prank(alice);
        d.publicResolver.setText(_node("x402xyz"), "url", "https://example.com");
        assertEq(d.publicResolver.text(_node("x402xyz"), "url"), "https://example.com");
    }

    function test_wrappedRegister_cannotBeRedirectedByFrontrunner() public {
        ASIWrappedRegistrar.RegisterArgs memory a = _wargs("prize", alice);
        vm.prank(alice);
        d.controller.commit(wreg.makeCommitment(a));
        vm.warp(block.timestamp + 61);
        feed.set(int256(ETH_USD));
        // bob copies alice's pending args but swaps the owner
        a.wrappedOwner = bob;
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        vm.expectRevert(); // CommitmentNotFound: secret is bound to the wrapped owner
        wreg.register{value: 1 ether}(a);
    }

    function test_wrappedRegisterWithUSDC() public {
        ASIWrappedRegistrar.RegisterArgs memory a = _wargs("agent", alice);
        vm.startPrank(alice);
        d.controller.commit(wreg.makeCommitment(a));
        vm.warp(block.timestamp + 61);
        feed.set(int256(ETH_USD));
        usdc.approve(address(wreg), 3e6);
        wreg.registerWithToken(a, address(usdc));
        vm.stopPrank();
        assertEq(d.nameWrapper.ownerOf(uint256(_node("agent"))), alice);
        assertEq(usdc.balanceOf(address(d.controller)), 3e6);
        assertEq(usdc.balanceOf(address(wreg)), 0);
    }

    function test_wrappedRenewKeepsWrapperInSync() public {
        _wregisterETH("abcd", alice);
        uint256 id = uint256(_node("abcd"));
        uint256 lh = uint256(keccak256("abcd"));
        vm.deal(bob, 1 ether);
        vm.prank(bob); // anyone can renew
        wreg.renew{value: 1 ether}("abcd", 365 days);
        (, , uint64 wexp) = d.nameWrapper.getData(id);
        assertEq(wexp, d.base.nameExpires(lh) + 90 days);
        assertGt(address(wreg).balance, 0);
        wreg.withdraw();
        assertEq(address(wreg).balance, 0);
        assertGt(safe.balance, 0);
    }

    function test_directControllerRenewDesyncs_andSyncRepairs() public {
        _wregisterETH("abcd", alice);
        uint256 id = uint256(_node("abcd"));
        uint256 lh = uint256(keccak256("abcd"));
        (, , uint64 oldWexp) = d.nameWrapper.getData(id);
        // renew on the controller only: registrar extends, wrapper does not
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        d.controller.renew{value: 1 ether}("abcd", 365 days, bytes32(0));
        (, , uint64 wexp) = d.nameWrapper.getData(id);
        assertEq(wexp, oldWexp);
        // past the old wrapper expiry the owner looks gone in the wrapper...
        vm.warp(oldWexp + 1);
        assertEq(d.nameWrapper.ownerOf(id), address(0));
        // ...until anyone calls the free sync
        wreg.sync("abcd");
        assertEq(d.nameWrapper.ownerOf(id), alice);
        (, , wexp) = d.nameWrapper.getData(id);
        assertEq(wexp, d.base.nameExpires(lh) + 90 days);
    }

    function test_wrappedRenewWithToken() public {
        _wregisterETH("abcd", alice);
        vm.startPrank(alice);
        usdt.approve(address(wreg), 3e6);
        wreg.renewWithToken("abcd", 365 days, address(usdt));
        vm.stopPrank();
        assertEq(usdt.balanceOf(address(wreg)), 3e6);
        wreg.withdrawToken(usdt);
        assertEq(usdt.balanceOf(safe), 3e6);
    }

    function test_wrappedRegistrarNeedsNoOtherRoles() public view {
        assertFalse(d.base.controllers(address(wreg)));
        assertEq(wreg.owner(), safe);
    }
}
