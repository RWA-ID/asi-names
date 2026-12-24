// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AsiRouter, IAsiRegistrar} from "../src/AsiRouter.sol";

interface ILive {
    function makeCommitment(IAsiRegistrar.RegisterArgs calldata a) external view returns (bytes32);
    function commit(bytes32 commitment) external;
    function ownerOf(uint256 id) external view returns (address);
    function nameExpires(uint256 id) external view returns (uint256);
    function addr(bytes32 node, uint256 coinType) external view returns (bytes memory);
    function text(bytes32 node, string calldata key) external view returns (string memory);
}

/// Runs against the live .asi contracts on a mainnet fork, with no role granted to the router:
///   FORK_URL=<mainnet rpc> forge test -vv
contract AsiRouterTest is Test {
    using SafeERC20 for IERC20;

    ILive constant WRAPPER = ILive(0xDbD333d657a56fA884Df3661B14460C8d9165b5E);
    ILive constant BASE = ILive(0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12);
    ILive constant RESOLVER = ILive(0xf8583956Da77F2f69162056DE9c029D264dC761E);
    address constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    address constant USDT = 0xdAC17F958D2ee523a2206206994597C13D831ec7;
    bytes32 constant ASI_NODE = 0xbc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e;
    string constant LABEL = "router-example-fork-test";

    AsiRouter router;
    address partner = makeAddr("exa-example-partner");
    address buyer = makeAddr("exa-example-buyer");
    address relayer = makeAddr("exa-example-relayer");
    bytes32 node = keccak256(abi.encodePacked(ASI_NODE, keccak256(bytes(LABEL))));

    function setUp() public {
        string memory url = vm.envOr("FORK_URL", string(""));
        if (bytes(url).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(url);
        router = new AsiRouter(partner, 5_000); // 50% on top
        // The address the test deploys to already holds dust on mainnet; start from zero.
        vm.deal(address(router), 0);
        vm.deal(buyer, 10 ether);
        deal(USDC, buyer, 1_000e6);
        deal(USDT, buyer, 1_000e6);
    }

    function _args() internal view returns (IAsiRegistrar.RegisterArgs memory a) {
        bytes[] memory data = new bytes[](2);
        data[0] = abi.encodeWithSignature(
            "setAddr(bytes32,uint256,bytes)", node, uint256(0x80000000), abi.encodePacked(buyer)
        );
        data[1] = abi.encodeWithSignature(
            "setText(bytes32,string,string)", node, "org.x402.origins", "https://api.example.com"
        );
        a = IAsiRegistrar.RegisterArgs(LABEL, buyer, 365 days, bytes32(uint256(7)), address(RESOLVER), data, 0, 0);
    }

    function _commit(IAsiRegistrar.RegisterArgs memory a) internal {
        ILive(address(router.CONTROLLER())).commit(ILive(address(router.REGISTRAR())).makeCommitment(a));
        vm.warp(block.timestamp + 61);
    }

    function _assertDelivered() internal view {
        assertEq(WRAPPER.ownerOf(uint256(node)), buyer, "name goes to the buyer");
        assertEq(RESOLVER.addr(node, 0x80000000), abi.encodePacked(buyer), "resolves to the buyer, not the router");
        assertEq(RESOLVER.text(node, "org.x402.origins"), "https://api.example.com");
    }

    function test_registerWithETH() public {
        IAsiRegistrar.RegisterArgs memory a = _args();
        _commit(a);
        (uint256 cost, uint256 markup) = router.quote(LABEL, 365 days, address(0), false);
        assertEq(markup, cost / 2);
        uint256 registrarFunds = address(router.CONTROLLER()).balance;

        vm.prank(buyer);
        router.register{value: 1 ether}(a);

        _assertDelivered();
        assertEq(buyer.balance, 10 ether - cost - markup, "excess refunded");
        assertEq(address(router).balance, markup, "router keeps only its markup");
        assertEq(address(router.CONTROLLER()).balance, registrarFunds + cost);

        vm.prank(partner);
        router.withdraw(address(0), partner);
        assertEq(partner.balance, markup);
    }

    function test_registerWithUSDC() public {
        _registerWithToken(USDC);
    }

    function test_registerWithUSDT() public {
        _registerWithToken(USDT); // USDT returns no bool and rejects approve over a non-zero allowance
    }

    function _registerWithToken(address token) internal {
        IAsiRegistrar.RegisterArgs memory a = _args();
        _commit(a);
        (uint256 cost, uint256 markup) = router.quote(LABEL, 365 days, token, false);
        assertEq(cost, 3e6);
        assertEq(markup, 1.5e6);

        vm.startPrank(buyer);
        IERC20(token).forceApprove(address(router), cost + markup);
        router.registerWithToken(a, token, cost + markup);
        vm.stopPrank();

        _assertDelivered();
        assertEq(IERC20(token).balanceOf(buyer), 1_000e6 - cost - markup);
        assertEq(IERC20(token).allowance(address(router), address(router.REGISTRAR())), 0);
        vm.prank(partner);
        router.withdraw(token, partner);
        assertEq(IERC20(token).balanceOf(partner), markup);
    }

    /// An agent platform can pay for a user: the name still belongs to args.wrappedOwner.
    function test_someoneElseCanPay() public {
        IAsiRegistrar.RegisterArgs memory a = _args();
        _commit(a);
        vm.deal(relayer, 1 ether);
        vm.prank(relayer);
        router.register{value: 1 ether}(a);
        _assertDelivered();
        assertEq(buyer.balance, 10 ether);
    }

    function test_renew() public {
        IAsiRegistrar.RegisterArgs memory a = _args();
        _commit(a);
        vm.prank(buyer);
        uint256 expires = router.register{value: 1 ether}(a);

        (uint256 cost, uint256 markup) = router.quote(LABEL, 365 days, address(0), true);
        uint256 before = buyer.balance;
        vm.prank(buyer);
        assertEq(router.renew{value: 1 ether}(LABEL, 365 days), expires + 365 days);
        assertEq(before - buyer.balance, cost + markup);

        (cost, markup) = router.quote(LABEL, 365 days, USDC, true);
        vm.startPrank(buyer);
        IERC20(USDC).forceApprove(address(router), cost + markup);
        assertEq(router.renewWithToken(LABEL, 365 days, USDC, cost + markup), expires + 730 days);
        vm.stopPrank();
        assertEq(BASE.nameExpires(uint256(keccak256(bytes(LABEL)))), expires + 730 days);
    }

    function test_RevertWhen_markupRaisedAfterQuote() public {
        IAsiRegistrar.RegisterArgs memory a = _args();
        _commit(a);
        (uint256 cost, uint256 markup) = router.quote(LABEL, 365 days, USDC, false);
        vm.prank(partner);
        router.setMarkup(10_000);
        vm.startPrank(buyer);
        IERC20(USDC).forceApprove(address(router), type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AsiRouter.CostAboveMax.selector, 6e6, cost + markup));
        router.registerWithToken(a, USDC, cost + markup);
        vm.stopPrank();
    }

    function test_RevertWhen_underpaidOrNotCommitted() public {
        IAsiRegistrar.RegisterArgs memory a = _args();
        vm.prank(buyer);
        vm.expectRevert(); // the live controller's CommitmentTooNew / CommitmentNotFound
        router.register{value: 1 ether}(a);

        _commit(a);
        (uint256 cost, uint256 markup) = router.quote(LABEL, 365 days, address(0), false);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(AsiRouter.CostAboveMax.selector, cost + markup, cost));
        router.register{value: cost}(a);
    }

    function test_onlyOwnerManages() public {
        vm.startPrank(buyer);
        vm.expectRevert();
        router.setMarkup(1);
        vm.expectRevert();
        router.withdraw(address(0), buyer);
        vm.stopPrank();
        vm.prank(partner);
        vm.expectRevert(AsiRouter.MarkupTooHigh.selector);
        router.setMarkup(10_001);
    }
}
