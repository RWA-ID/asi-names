// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import "forge-std/Script.sol";
import { MarketplaceV3 } from "tw/prebuilts/marketplace/entrypoint/MarketplaceV3.sol";
import { EnglishAuctionsLogic as L } from "tw/prebuilts/marketplace/english-auctions/EnglishAuctionsLogic.sol";
import { TWProxy } from "tw/infra/TWProxy.sol";
import "@thirdweb-dev/dynamic-contracts/src/interface/IExtension.sol";

/// Deploys thirdweb's MarketplaceV3 with only its English auctions. The Safe is the admin from the
/// first block; the deployer never holds a role. Nothing can be listed until Safe batch 21.
///   ./deploy.sh          dry run
///   ./deploy.sh --send   deploy
contract DeployAuction is Script, IExtension {
    address constant SAFE = 0x589198Af132Aa196866478677535EE2F343a945C;
    address constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;

    function run() external returns (address auction) {
        require(block.chainid == 1, "mainnet only");
        require(SAFE.code.length > 0 && WETH.code.length > 0, "wrong chain");

        // deploy.sh passes the key in the environment, so it never appears in the command line.
        uint256 key = vm.envOr("DEPLOYER_KEY", uint256(0));
        address deployer = key == 0 ? msg.sender : vm.addr(key);
        require(deployer == 0x5f11a48230f7CdaB91A2361576239091E4b1165b, "not the expected deployer key");
        if (key == 0) vm.startBroadcast();
        else vm.startBroadcast(key);
        address logic = address(new L(WETH));
        // No royalty engine: .asi names have no royalties.
        address impl = address(
            new MarketplaceV3(MarketplaceV3.MarketplaceConstructorParams(_extensions(logic), address(0), WETH))
        );
        // Admin: the Safe. No trusted forwarders. Our own platform fee: 0.
        auction = address(new TWProxy(impl, abi.encodeCall(MarketplaceV3.initialize, (SAFE, "", new address[](0), SAFE, 0))));
        vm.stopBroadcast();

        MarketplaceV3 m = MarketplaceV3(payable(auction));
        (address feeTo, uint16 bps) = m.getPlatformFeeInfo();
        require(feeTo == SAFE && bps == 0, "fee");
        require(m.hasRole(0x00, SAFE) && m.hasRole(keccak256("EXTENSION_ROLE"), SAFE), "Safe is not admin");
        require(!m.hasRole(0x00, deployer) && !m.hasRole(keccak256("EXTENSION_ROLE"), deployer), "deployer has a role");
        require(L(auction).totalAuctions() == 0, "auctions extension missing");

        console.log("logic          ", logic);
        console.log("implementation ", impl);
        console.log("AUCTION (proxy)", auction);
    }

    function _extensions(address logic) internal pure returns (Extension[] memory e) {
        e = new Extension[](1);
        e[0].metadata = ExtensionMetadata("EnglishAuctionsLogic", "", logic);
        ExtensionFunction[] memory f = new ExtensionFunction[](12);
        f[0] = ExtensionFunction(L.totalAuctions.selector, "totalAuctions()");
        f[1] = ExtensionFunction(L.createAuction.selector, "createAuction((address,uint256,uint256,address,uint256,uint256,uint64,uint64,uint64,uint64))");
        f[2] = ExtensionFunction(L.cancelAuction.selector, "cancelAuction(uint256)");
        f[3] = ExtensionFunction(L.collectAuctionPayout.selector, "collectAuctionPayout(uint256)");
        f[4] = ExtensionFunction(L.collectAuctionTokens.selector, "collectAuctionTokens(uint256)");
        f[5] = ExtensionFunction(L.bidInAuction.selector, "bidInAuction(uint256,uint256)");
        f[6] = ExtensionFunction(L.isNewWinningBid.selector, "isNewWinningBid(uint256,uint256)");
        f[7] = ExtensionFunction(L.getAuction.selector, "getAuction(uint256)");
        f[8] = ExtensionFunction(L.getAllAuctions.selector, "getAllAuctions(uint256,uint256)");
        f[9] = ExtensionFunction(L.getAllValidAuctions.selector, "getAllValidAuctions(uint256,uint256)");
        f[10] = ExtensionFunction(L.getWinningBid.selector, "getWinningBid(uint256)");
        f[11] = ExtensionFunction(L.isAuctionExpired.selector, "isAuctionExpired(uint256)");
        e[0].functions = f;
    }
}
