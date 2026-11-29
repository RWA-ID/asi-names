// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ASIWrappedRegistrar} from "../contracts/asi/ASIWrappedRegistrar.sol";
import {ASIRegistrarController} from "../contracts/asi/ASIRegistrarController.sol";
import {INameWrapper} from "../contracts/ens/wrapper/INameWrapper.sol";
import {IMetadataService} from "../contracts/ens/wrapper/IMetadataService.sol";
import {NameWrapper} from "../contracts/ens/wrapper/NameWrapper.sol";
import {IPriceOracle} from "../contracts/ens/ethregistrar/IPriceOracle.sol";

/// End-to-end against live mainnet .asi:
///   FORK_URL=https://ethereum-rpc.publicnode.com forge test --match-contract WrappedFork -vv
contract WrappedForkTest is Test {
    address constant SAFE = 0x589198Af132Aa196866478677535EE2F343a945C;
    ASIRegistrarController constant CTL = ASIRegistrarController(0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB);
    NameWrapper constant NW = NameWrapper(0xDbD333d657a56fA884Df3661B14460C8d9165b5E);
    address constant RESOLVER = 0xf8583956Da77F2f69162056DE9c029D264dC761E;
    address constant META = 0x5591A2B89769aEE3B2bA481830A54a393E02A2c8;
    bytes32 constant ASI_NODE = 0xbc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e;

    ASIWrappedRegistrar wreg;
    address user;

    function setUp() public {
        string memory url = vm.envOr("FORK_URL", string(""));
        if (bytes(url).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(url);
        wreg = new ASIWrappedRegistrar(CTL, INameWrapper(address(NW)), SAFE);
        // the two pending Safe transactions
        vm.startPrank(SAFE);
        NW.setController(address(wreg), true);
        NW.setMetadataService(IMetadataService(META));
        vm.stopPrank();
        user = vm.addr(uint256(keccak256(abi.encode("asi-e2e", block.number))));
        require(user.code.length == 0, "test user has code on mainnet");
        vm.deal(user, 1 ether);
    }

    function test_liveRegisterAndWrap() public {
        string memory label = "forktest-asi-e2e";
        bytes32 node = keccak256(abi.encodePacked(ASI_NODE, keccak256(bytes(label))));
        bytes[] memory data = new bytes[](1);
        data[0] = abi.encodeWithSignature("setAddr(bytes32,uint256,bytes)", node, uint256(0x80000000), abi.encodePacked(user));
        ASIWrappedRegistrar.RegisterArgs memory a = ASIWrappedRegistrar.RegisterArgs({
            label: label, wrappedOwner: user, duration: 365 days, userSecret: bytes32(uint256(42)),
            resolver: RESOLVER, data: data, ownerControlledFuses: 0, referrer: bytes32(0)
        });
        vm.startPrank(user);
        CTL.commit(wreg.makeCommitment(a));
        vm.warp(block.timestamp + 61);
        vm.roll(block.number + 5);
        IPriceOracle.Price memory p = CTL.rentPrice(label, 365 days);
        // the live Chainlink feed is "stale" after warping only if > 3h; 61s is fine
        wreg.register{value: p.base + p.premium}(a);
        vm.stopPrank();

        assertEq(NW.ownerOf(uint256(node)), user);
        string memory uri = NW.uri(uint256(node));
        assertEq(keccak256(bytes(uri)), keccak256(bytes(IMetadataService(META).uri(uint256(node)))));
        emit log_named_string("uri prefix", _prefix(uri, 40));

        // renew through the wrapper keeps both expiries in sync
        vm.deal(address(this), 1 ether);
        wreg.renew{value: 0.01 ether}(label, 365 days);
        (,, uint64 wexp) = NW.getData(uint256(node));
        assertEq(uint256(wexp), CTL.base().nameExpires(uint256(keccak256(bytes(label)))) + 90 days);
    }

    receive() external payable {}

    function _prefix(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = bytes(s); bytes memory o = new bytes(n);
        for (uint256 i; i < n; ++i) o[i] = b[i];
        return string(o);
    }
}
